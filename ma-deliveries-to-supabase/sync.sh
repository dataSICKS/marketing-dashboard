#!/bin/zsh
# Driveに置かれた配信実績CSVを取り込み、元データの鮮度を見張る。launchdから毎朝呼ぶ。
# 元の運用は毎週水曜の手作業なので、催促の通知は木曜だけに絞る（毎日鳴らすと読まれなくなる）。
set -u
cd "$(dirname "$0")" || exit 1
PY=/usr/bin/python3

echo "===== $(date '+%Y-%m-%d %H:%M:%S') ====="

if ! "$PY" fetch_drive.py; then
  "$PY" -c 'import notify; notify.post_slack(":rotating_light: *MA配信実績: DriveからのCSV取得が失敗しました*\nログ: `ma-deliveries-to-supabase/logs/sync.log`")'
  exit 1
fi

if ! "$PY" run.py --only-new; then
  "$PY" -c 'import notify; notify.post_slack(":rotating_light: *MA配信実績: Supabaseへの取り込みが失敗しました*\nログ: `ma-deliveries-to-supabase/logs/sync.log`")'
  exit 1
fi

if [[ "$(date +%u)" == "4" ]]; then
  "$PY" check_freshness.py
else
  "$PY" check_freshness.py --print
fi
