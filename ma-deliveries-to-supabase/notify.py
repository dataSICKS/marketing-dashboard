"""Slack通知モジュール（chat.postMessage / Bot Token方式）。

設定は .env の SLACK_BOT_TOKEN / SLACK_CHANNEL_ID から読む。
ecforce-to-sheets / ecforce-efo-to-supabase と同じワークスペースのBotを使う。
"""

import os
from pathlib import Path

import requests
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")

SLACK_BOT_TOKEN = os.environ.get("SLACK_BOT_TOKEN", "")
SLACK_CHANNEL_ID = os.environ.get("SLACK_CHANNEL_ID", "")


def post_slack(text: str, channel: str = None) -> None:
    """Slackにメッセージを投稿する。トークン未設定時は警告して何もしない。"""
    token = SLACK_BOT_TOKEN
    channel = channel or SLACK_CHANNEL_ID
    if not token or not channel:
        print("  ! Slack設定(SLACK_BOT_TOKEN/SLACK_CHANNEL_ID)が無いため通知をスキップ")
        return

    resp = requests.post(
        "https://slack.com/api/chat.postMessage",
        headers={"Authorization": f"Bearer {token}"},
        json={"channel": channel, "text": text, "mrkdwn": True},
        timeout=30,
    )
    data = resp.json()
    if not data.get("ok"):
        print(f"  ! Slack投稿失敗: {data.get('error')}")
        return
    print(f"  ✓ Slack通知を送信しました（ch={channel}）")
