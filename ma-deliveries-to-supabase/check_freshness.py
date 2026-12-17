#!/usr/bin/env python3
"""メルマガ解除分析の元データが更新され続けているかを見張る。

この分析は3つの手作業に依存していて、どれが止まっても画面は**エラーを出さずに
古い数字を出し続ける**。2026-11-12頃から5週間止まり、誰も気づかなかった。

    /usr/bin/python3 check_freshness.py          # 遅れていればSlackに通知
    /usr/bin/python3 check_freshness.py --print  # 通知せず結果だけ出す
"""
import argparse
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests
import yaml
from google.oauth2.service_account import Credentials
from googleapiclient.discovery import build

import notify

HERE = Path(__file__).parent
CFG = yaml.safe_load(open(HERE / "config.yml"))
SB = CFG["supabase"]
CREDENTIALS = HERE.parent.parent / "meta-ads-to-sheets" / "credentials.json"

JST = timezone(timedelta(hours=9))
OPTOUT_SHEET_ID = "1zITxm8hxMkjNYJb7CKqY1B7JzQWvv20N8afMBkZWVbU"
OPTOUT_TAB = "20260101以降のオプトアウトリスト"
DRIVE_FOLDER = "1onjS6IBW75WHlTF7ThCOB-_1YNqsI3-M"

# 元の運用は毎週水曜。1週飛んだら気づきたいので、1週間＋猶予で切る
LIMITS = {"optout": 10, "drive": 12, "deliveries": 16}


def today_jst():
    return datetime.now(JST).date()


def _google(scope):
    return Credentials.from_service_account_file(str(CREDENTIALS), scopes=[scope])


def optout_latest():
    """オプトアウトリストの最終行の日付。A列は昇順に積まれている。"""
    service = build("sheets", "v4", cache_discovery=False,
                    credentials=_google("https://www.googleapis.com/auth/spreadsheets.readonly"))
    values = service.spreadsheets().values().get(
        spreadsheetId=OPTOUT_SHEET_ID, range=f"{OPTOUT_TAB}!A:A").execute().get("values", [])
    for row in reversed(values):
        text = (row[0] if row else "").strip().replace("/", "-")
        if len(text) == 10:
            return date.fromisoformat(text)
    return None


def drive_latest():
    """配信実績CSVが最後にDriveへ置かれた日。"""
    service = build("drive", "v3", cache_discovery=False,
                    credentials=_google("https://www.googleapis.com/auth/drive.readonly"))
    files = service.files().list(
        q=f"'{DRIVE_FOLDER}' in parents and trashed=false",
        fields="files(createdTime)", pageSize=1000).execute().get("files", [])
    stamps = [f["createdTime"][:10] for f in files if f.get("createdTime")]
    return date.fromisoformat(max(stamps)) if stamps else None


def deliveries_latest():
    """ma_deliveries に入っている最新の配信日。"""
    key = SB["service_role_key"]
    r = requests.get(f'{SB["url"].rstrip("/")}/rest/v1/{SB["table"]}',
                     params={"select": "delivery_date", "order": "delivery_date.desc", "limit": 1},
                     headers={"apikey": key, "Authorization": f"Bearer {key}"}, timeout=60)
    r.raise_for_status()
    rows = r.json()
    return date.fromisoformat(rows[0]["delivery_date"]) if rows else None


CHECKS = [
    ("optout", "オプトアウトリスト（スプシ手貼り）", optout_latest),
    ("drive", "配信実績CSV（Driveへの設置）", drive_latest),
    ("deliveries", "ma_deliveries（Supabase取り込み）", deliveries_latest),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--print", dest="show", action="store_true", help="通知せず結果だけ出す")
    args = ap.parse_args()

    today = today_jst()
    lines, stale = [], []
    for key, label, fetch in CHECKS:
        try:
            latest = fetch()
        except Exception as err:
            lines.append(f"・{label}: 確認できません（{type(err).__name__}）")
            stale.append(label)
            continue
        if latest is None:
            lines.append(f"・{label}: データがありません")
            stale.append(label)
            continue
        lag = (today - latest).days
        mark = "⚠️" if lag > LIMITS[key] else "✅"
        lines.append(f"{mark} {label}: 最新 {latest}（{lag}日前）")
        if lag > LIMITS[key]:
            stale.append(label)

    body = "\n".join(lines)
    print(body, flush=True)

    if args.show or not stale:
        return
    notify.post_slack(
        ":warning: *メルマガ解除分析の元データが更新されていません*\n"
        f"{body}\n"
        "更新手順: Playbook「Abema＿MAレポート」（毎週水曜）。"
        "CSVがDriveに置かれれば翌朝の取り込みで自動反映されます。")


if __name__ == "__main__":
    main()
