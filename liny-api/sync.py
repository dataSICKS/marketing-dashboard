#!/usr/bin/env python3
"""LINY API → Supabase（liny_tag / liny_friend / liny_friend_tag）。日次で回す。

    /usr/bin/python3 sync.py            # 取得してSupabaseへ
    /usr/bin/python3 sync.py --dry-run  # 取得してout/に保存するだけ

タグは**全件**対象にする。include_tags[] の上限100個を超えるぶんは複数パスに分けて
友だちを取り直す（診断タグが増えても設計を変えずに済むようにするため）。
"""
import argparse, datetime as dt, json, sys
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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true", help="Supabaseへ入れずout/に保存するだけ")
    args = parser.parse_args()

    folders, tags, friends = fetch()
    tp_folders, points, passes = fetch_touchpoints()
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
    print("Supabaseへ投入しました。")


if __name__ == "__main__":
    main()
