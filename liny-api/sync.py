#!/usr/bin/env python3
"""LINY API → Supabase（liny_tag / liny_friend / liny_friend_tag）。日次で回す。

    /usr/bin/python3 sync.py            # 取得してSupabaseへ
    /usr/bin/python3 sync.py --dry-run  # 取得してout/に保存するだけ

タグは**全件**対象にする。include_tags[] の上限100個を超えるぶんは複数パスに分けて
友だちを取り直す（診断タグが増えても設計を変えずに済むようにするため）。
"""
import argparse, collections, datetime as dt, json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import liny


def fetch():
    bearer = liny.token()
    folders = {f["id"]: f["name"] for f in liny.get("/tag-folders", bearer=bearer)["data"]}
    tags = liny.paginate("/tags", {"limit": 1000}, bearer)
    print(f"タグ {len(tags)}件 / フォルダ {len(folders)}件", flush=True)

    ids = [t["id"] for t in tags]
    passes = [ids[i:i + liny.TAGS_PER_PASS] for i in range(0, len(ids), liny.TAGS_PER_PASS)] or [[]]
    print(f"友だちを {len(passes)}パスで取得します（include_tags は1回に{liny.TAGS_PER_PASS}個まで）", flush=True)

    merged = {}
    for number, chunk in enumerate(passes, 1):
        cursor, pages = None, 0
        while True:
            params = {"limit": 1000, **({"include_tags[]": chunk} if chunk else {}),
                      **({"cursor": cursor} if cursor else {})}
            page = liny.get("/friends", params, bearer)
            for friend in page.get("data") or []:
                record = merged.setdefault(friend["id"], {
                    "friend_id": friend["id"],
                    "created_at": friend.get("created_at"),
                    "is_blocked": bool(friend.get("is_blocked")),
                    "display_status": friend.get("display_status"),
                    "tags": {},
                })
                # 後のパスの方が新しいので、ブロック状態は上書きする
                record["is_blocked"] = bool(friend.get("is_blocked"))
                record["display_status"] = friend.get("display_status")
                for tag in friend.get("tags") or []:
                    record["tags"][tag["id"]] = tag.get("attached_at")
            cursor = page.get("next_cursor")
            pages += 1
            if not cursor:
                break
        print(f"  パス{number}/{len(passes)} 完了（{pages}ページ・累計 {len(merged):,}人）", flush=True)

    return folders, tags, list(merged.values())


def fetch_touchpoints():
    """流入経路と、その通過（友だち単位・時刻つき）。

    **これはタグより CV 計測に向いている。** 複数回の通過がそれぞれ別の行で返る
    （2026-12-01実測: SICKS検証用は18行でユニーク2人。1人が44分で17回通過していた）。
    友だち追加後にも通過できるので、サンクスページに置けば人単位のCVになる。
    """
    bearer = liny.token()
    folders = {f["id"]: f["name"] for f in liny.get("/touchpoint-folders", None, bearer)["data"]}
    points = liny.get("/touchpoints", {"limit": 1000}, bearer)["data"]
    print(f"流入経路 {len(points)}件 / フォルダ {len(folders)}件", flush=True)

    passes = []
    for point in points:
        rows = liny.paginate(f"/touchpoints/{point['id']}/friends", {"limit": 1000}, bearer, cap=60)
        for row in rows:
            if not row.get("passed_at"):
                continue
            passes.append({"friend_id": row["id"], "touchpoint_id": point["id"],
                           "passed_at": row["passed_at"], "query_params": row.get("query_params")})
        print(f"  {point['name'][:24]:26} {len(rows):>7,}件", flush=True)
    return folders, points, passes


URL_ACCESS = re.compile(r"url\[([^\]]+)\]へアクセスがありました")
IDENTIFIER = re.compile(r"[?&]u=([^&\s]+)")
# systemログの文型（2026-12-01に実物で確認）
SCENARIO_REGISTER = re.compile(r"シナリオ\[([^\]]+)\]へ登録")
SCENARIO_START = re.compile(r"\[シナリオ開始\](.+?)が開始されました")
SCENARIO_STOP = re.compile(r"\[シナリオ停止\](.+?)が停止されました")
# 読了だけ角括弧の目印が無い。既知のシナリオ名と一致する行だけ拾う（誤検出を防ぐため）
SCENARIO_DONE = re.compile(r"^(.+?)を読了しました$", re.MULTILINE)
# 予約配信だと `[シナリオ開始]予約されていた◯◯が開始されました` になり、
# 接頭辞が名前に混ざって同じシナリオが2つに割れる。剥がす。
SCENARIO_PREFIX = re.compile(r"^予約されていた")
# 友だちの追加・ブロック。**ブロック日時はここにしか無い**（/friends は現在の is_blocked だけ）
FRIEND_EVENTS = {"【フォローされました】": "follow", "【ブロックされました】": "block"}


def scenario_name(raw):
    return SCENARIO_PREFIX.sub("", raw.strip()).strip()


def fetch_message_events(since):
    """計測URLへのアクセスを /messages の systemログから拾う。クリック数の実測になる。

    **`/messages` は日付で絞れない**（`sent_at_from` を渡しても無視される）。
    新しい順に返るので、`since` より古くなったら止める。
    友だち5万人規模で1日あたり約1,000件なので、limit=1000 で1日1リクエスト。
    """
    bearer = liny.token()
    rows, cursor, pages = [], None, 0
    while pages < 800:
        page = liny.get("/messages", {"limit": 1000, **({"cursor": cursor} if cursor else {})}, bearer)
        data = page.get("data") or []
        rows += data
        pages += 1
        oldest = min((x["sent_at"] for x in data), default="")
        cursor = page.get("next_cursor")
        if not cursor or not oldest or oldest[:10] < since:
            break
    print(f"メッセージ {len(rows):,}件（{pages}ページ・{since}以降）", flush=True)

    system = [(r["friend_id"], r["sent_at"], (r.get("content") or {}).get("text") or "")
              for r in rows if r.get("direction") == "system"]

    access = []
    for friend_id, at, text in system:
        for url in URL_ACCESS.findall(text):
            found = IDENTIFIER.search(url)
            access.append({"friend_id": friend_id, "accessed_at": at,
                           "url": url, "identifier": found.group(1) if found else None})
    unique = {(a["friend_id"], a["accessed_at"], a["url"]): a for a in access}
    print(f"URLアクセス {len(unique):,}件（重複{len(access) - len(unique)}件を除外）", flush=True)

    # 読了の誤検出を防ぐため、先に「確実なシナリオ名」を集める
    known = set()
    for _, _, text in system:
        known |= set(scenario_name(x) for x in SCENARIO_REGISTER.findall(text))
        known |= set(scenario_name(x) for x in SCENARIO_START.findall(text))
        known |= set(scenario_name(x) for x in SCENARIO_STOP.findall(text))

    events = {}
    for friend_id, at, text in system:
        found = [("registered", scenario_name(n)) for n in SCENARIO_REGISTER.findall(text)]
        found += [("started", scenario_name(n)) for n in SCENARIO_START.findall(text)]
        found += [("stopped", scenario_name(n)) for n in SCENARIO_STOP.findall(text)]
        found += [("completed", scenario_name(n)) for n in SCENARIO_DONE.findall(text)
                  if scenario_name(n) in known]
        for event, name in found:
            events[(friend_id, name, event, at)] = {
                "friend_id": friend_id, "scenario_name": name, "event": event, "occurred_at": at}
    print(f"シナリオ {len(known)}本 / イベント {len(events):,}件", flush=True)

    friend_events = {}
    for friend_id, at, text in system:
        for marker, name in FRIEND_EVENTS.items():
            if marker in text:
                friend_events[(friend_id, name, at)] = {
                    "friend_id": friend_id, "event": name, "occurred_at": at}
    counts = collections.Counter(v["event"] for v in friend_events.values())
    print(f"友だちイベント 追加{counts['follow']:,} / ブロック{counts['block']:,}", flush=True)

    return list(unique.values()), list(events.values()), list(friend_events.values())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true", help="Supabaseへ入れずout/に保存するだけ")
    parser.add_argument("--messages-since", default=None,
                        help="URLアクセスを遡る日付（既定は30日前）。初回だけ古い日付を指定する")
    args = parser.parse_args()

    folders, tags, friends = fetch()
    tp_folders, points, passes = fetch_touchpoints()
    since = args.messages_since or (dt.date.today() - dt.timedelta(days=30)).isoformat()
    access, scenario_events, friend_events = fetch_message_events(since)
    templates = liny.paginate("/templates", {"limit": 1000}, liny.token())
    try:
        tpl_folders = {x["id"]: x["name"] for x in liny.get("/template-folders", bearer=liny.token())["data"]}
    except SystemExit:
        tpl_folders = {}
    synced_at = dt.datetime.now(dt.timezone.utc).isoformat()

    tag_rows = [{"tag_id": t["id"], "name": t["name"],
                 "folder": folders.get(t.get("folder_id")), "synced_at": synced_at} for t in tags]
    friend_rows, link_rows, event_rows = [], [], []
    for f in friends:
        if not f["created_at"]:
            continue  # 追加日時が無い行は Day の起点が決まらないので捨てる
        friend_rows.append({k: f[k] for k in ("friend_id", "created_at", "is_blocked", "display_status")}
                           | {"synced_at": synced_at})
        for tag_id, attached_at in f["tags"].items():
            link_rows.append({"friend_id": f["friend_id"], "tag_id": tag_id, "attached_at": attached_at})
            # 履歴側は付与日時が無いと時系列に使えないので入れない
            if attached_at:
                event_rows.append({"friend_id": f["friend_id"], "tag_id": tag_id,
                                   "attached_at": attached_at, "first_seen_at": synced_at})

    point_rows = [{"touchpoint_id": p["id"], "name": p["name"],
                   "folder": tp_folders.get(p.get("folder_id")), "synced_at": synced_at} for p in points]
    pass_rows = [row | {"first_seen_at": synced_at} for row in passes]
    access_rows = [row | {"first_seen_at": synced_at} for row in access]
    scenario_rows = [row | {"first_seen_at": synced_at} for row in scenario_events]
    friend_event_rows = [row | {"first_seen_at": synced_at} for row in friend_events]
    template_rows = [{"template_id": t["id"], "name": t["name"], "type": t.get("type"),
                      "folder": tpl_folders.get(t.get("folder_id")), "synced_at": synced_at} for t in templates]

    liny.OUT.mkdir(exist_ok=True)
    (liny.OUT / "tags.json").write_text(json.dumps(tags, ensure_ascii=False))
    (liny.OUT / "tag_folders.json").write_text(json.dumps({str(k): v for k, v in folders.items()}, ensure_ascii=False))
    (liny.OUT / "friends.json").write_text(json.dumps(
        [{k: v for k, v in f.items() if k != "tags"} | {"tags": [[i, a] for i, a in f["tags"].items()]}
         for f in friends], ensure_ascii=False))

    (liny.OUT / "touchpoints.json").write_text(json.dumps(points, ensure_ascii=False))
    (liny.OUT / "touchpoint_passes.json").write_text(json.dumps(passes, ensure_ascii=False))

    dropped = len(friends) - len(friend_rows)
    no_attached = len(link_rows) - len(event_rows)
    print(f"\nタグ {len(tag_rows):,} / 友だち {len(friend_rows):,}"
          f"{f'（追加日時なしを{dropped}件除外）' if dropped else ''} / 紐づけ {len(link_rows):,}"
          f" / 履歴 {len(event_rows):,}{f'（付与日時なしを{no_attached:,}件除外）' if no_attached else ''}")
    print(f"流入経路 {len(point_rows):,} / 通過 {len(pass_rows):,}")
    print(f"テンプレート {len(template_rows):,} / URLアクセス {len(access_rows):,}"
          f" / シナリオイベント {len(scenario_rows):,} / 友だちイベント {len(friend_event_rows):,}")

    if args.dry_run:
        print("--dry-run なのでSupabaseへは入れていません。")
        return

    liny.upsert("liny_tag", tag_rows, "tag_id")
    liny.upsert("liny_friend", friend_rows, "friend_id")
    # タグは外されることがある。残骸を残さないため全消し→全入れ（line_url_cv と同じ作法）
    liny.delete_all("liny_friend_tag", "friend_id=gte.0")
    liny.insert("liny_friend_tag", link_rows)
    # 履歴は追記のみ。既にある (friend_id, tag_id, attached_at) は触らないので
    # LINY側で上書き・取り外し・友だち削除が起きても過去の付与日時が残る。
    liny.upsert_ignore("liny_tag_event", event_rows, "friend_id,tag_id,attached_at")
    liny.upsert("liny_touchpoint", point_rows, "touchpoint_id")
    # 通過も追記のみ。同じ秒に2回通過した分は取りこぼすが、重複として落ちるほうが都合がよい。
    liny.upsert_ignore("liny_touchpoint_pass", pass_rows, "friend_id,touchpoint_id,passed_at")
    liny.upsert("liny_template", template_rows, "template_id")
    # アクセスも追記のみ。遡る窓が重なっても既存行は触らない。
    liny.upsert_ignore("liny_url_access", access_rows, "friend_id,accessed_at,url")
    liny.upsert_ignore("liny_scenario_event", scenario_rows,
                       "friend_id,scenario_name,event,occurred_at")
    liny.upsert_ignore("liny_friend_event", friend_event_rows, "friend_id,event,occurred_at")
    print("Supabaseへ投入しました。")


if __name__ == "__main__":
    main()
