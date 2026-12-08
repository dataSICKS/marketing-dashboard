"""`GAS_IR_RAW_ECF`（LINE実績レポート内）を Supabase に蓄積する日次パイプライン。

**ECforceのLPごと（広告URLごと）のアクセス数とCV数**を全媒体ぶん持つ唯一の生きたソース。
`BQ_ECF_広告集計`（18種）はこれの部分集合で、2026-12-07に41日間・626組で
access_count と cv_order が**100%一致**することを確認している。

⚠️ **シートは40日ローリング**。窓から外れた日はシートから消えるため、
`run.py` と同じく「シートに現れている日付ぶんだけ DELETE→INSERT」で履歴を貯める。

⚠️ このシートは**リンク共有されていない**ので CSVエクスポート（認証不要）が使えない。
サービスアカウントで Sheets API を叩く。

    /usr/bin/python3 run_lp.py            # 取り込み
    /usr/bin/python3 run_lp.py --dry-run  # 投入せず件数・サンプルのみ
"""
import json
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests
import yaml
from google.oauth2 import service_account
from googleapiclient.discovery import build

HERE = Path(__file__).parent
CFG = yaml.safe_load(open(HERE / "config.yml"))
LP = CFG["lp_sheet"]
SB = CFG["supabase"]

# シートの列順（A〜S）。ヘッダ名ではなく位置で読む（ヘッダが変わったら検知したいので下で照合する）
COLUMNS = [
    "ad_period", "ad_url", "ad_url_group_name", "ad_date", "device",
    "order_amount", "sales_amount", "access_count", "cv_order", "cvr_order",
    "cv_payment", "cvr_payment", "cost", "cv_up_sell", "cv_thanks_up_sell",
    "cv_thanks_cross_sell", "offer_success_rate_up_sell",
    "offer_success_rate_thanks_up_sell", "offer_success_rate_thanks_cross_sell",
]
# DBに入れる列（率はアクセス/CVから出せるので持たない。ad_period も ad_date と重複）
INT_COLS = ["access_count", "cv_order", "cv_payment",
            "cv_up_sell", "cv_thanks_up_sell", "cv_thanks_cross_sell"]
NUM_COLS = ["order_amount", "sales_amount", "cost"]
TEXT_COLS = ["ad_url", "ad_url_group_name", "device"]

EPOCH = date(1899, 12, 30)  # Sheetsのシリアル値の起点


def serial_to_date(value):
    """UNFORMATTED_VALUE だと日付はシリアル値で返る。文字列で来た場合も通す。"""
    if isinstance(value, (int, float)):
        return (EPOCH + timedelta(days=int(value))).isoformat()
    text = str(value or "").strip().replace("/", "-")
    return text if len(text) == 10 else ""


def fetch_rows():
    credentials = service_account.Credentials.from_service_account_file(
        LP["credentials"], scopes=["https://www.googleapis.com/auth/spreadsheets.readonly"])
    service = build("sheets", "v4", credentials=credentials, cache_discovery=False)
    values = service.spreadsheets().values().get(
        spreadsheetId=LP["spreadsheet_id"], range=LP["range"],
        valueRenderOption="UNFORMATTED_VALUE").execute().get("values", [])
    if not values:
        raise RuntimeError("シートが空です")

    header = [str(x).strip() for x in values[0]]
    if header[:len(COLUMNS)] != COLUMNS:
        raise RuntimeError(
            "列の並びが変わっています。位置で読んでいるため中断します。\n"
            f"  期待: {COLUMNS}\n  実際: {header}")

    def num(value):
        if isinstance(value, (int, float)):
            return value
        text = str(value or "").strip().replace(",", "")
        try:
            return float(text)
        except ValueError:
            return 0

    rows, skipped = [], 0
    for raw in values[1:]:
        cell = dict(zip(COLUMNS, raw))
        ad_url = str(cell.get("ad_url") or "").strip()
        ad_date = serial_to_date(cell.get("ad_date"))
        if not ad_url or not ad_date:
            skipped += 1
            continue
        row = {"ad_url": ad_url, "ad_date": ad_date}
        for key in TEXT_COLS[1:]:
            row[key] = str(cell.get(key) or "").strip() or None
        for key in INT_COLS:
            row[key] = int(num(cell.get(key)))
        for key in NUM_COLS:
            row[key] = num(cell.get(key))
        rows.append(row)

    # (ad_url, ad_date) が一意である前提。崩れたら黙って潰さず止める。
    seen = {}
    for row in rows:
        key = (row["ad_url"], row["ad_date"])
        if key in seen:
            raise RuntimeError(f"(ad_url, ad_date) が重複しています: {key}")
        seen[key] = True
    if skipped:
        print(f"  ⚠️ 広告URLか日付が空の {skipped} 行を除外しました", flush=True)
    return rows


def headers():
    key = SB["service_role_key"]
    return {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}


def upsert(rows):
    base = SB["url"].rstrip("/")
    table = LP["table"]
    dates = sorted({r["ad_date"] for r in rows})
    synced = datetime.now(timezone.utc).isoformat()

    inlist = ",".join(f'"{d}"' for d in dates)
    deleted = requests.delete(f"{base}/rest/v1/{table}?ad_date=in.({inlist})",
                              headers={**headers(), "Prefer": "return=minimal"}, timeout=180)
    if deleted.status_code not in (200, 204):
        raise RuntimeError(f"DELETE失敗: {deleted.status_code} {deleted.text[:300]}")

    payload = [{**r, "synced_at": synced} for r in rows]
    total = 0
    for index in range(0, len(payload), 1000):
        chunk = payload[index:index + 1000]
        inserted = requests.post(f"{base}/rest/v1/{table}",
                                 headers={**headers(), "Prefer": "return=minimal"},
                                 data=json.dumps(chunk), timeout=180)
        if inserted.status_code not in (200, 201, 204):
            raise RuntimeError(f"INSERT失敗: {inserted.status_code} {inserted.text[:300]}")
        total += len(chunk)
    return total, len(dates)


def main():
    rows = fetch_rows()
    dates = sorted({r["ad_date"] for r in rows})
    print(f"シート取得: {len(rows):,} 行 / 日付 {dates[0]}〜{dates[-1]}（{len(dates)}日）"
          f" / 広告URL {len({r['ad_url'] for r in rows}):,} 種", flush=True)
    if "--dry-run" in sys.argv:
        for row in rows[:3]:
            print("  ", row, flush=True)
        print("※ --dry-run のため投入していません。", flush=True)
        return
    total, days = upsert(rows)
    print(f"投入完了: {total:,} 行（{days} 日付分を更新／窓から外れた過去日はDBに保持）", flush=True)


if __name__ == "__main__":
    main()
