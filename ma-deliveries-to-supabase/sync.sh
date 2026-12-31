#!/bin/zsh
# メルマガ解除分析の元データが更新され続けているか見張る。launchdから毎朝呼ぶ。
# 配信実績の取り込みは `ma_raw` タブ経由（api-serverの /newsletter/sync）に移したので、
# ここではDriveのCSVは触らない（run.py は過去分のバックフィル用に残してある）。
# 元の運用は毎週水曜の手作業なので、催促の通知は木曜だけに絞る（毎日鳴らすと読まれなくなる）。
set -u
cd "$(dirname "$0")" || exit 1
PY=/usr/bin/python3

echo "===== $(date '+%Y-%m-%d %H:%M:%S') ====="

if [[ "$(date +%u)" == "4" ]]; then
  "$PY" check_freshness.py
else
  "$PY" check_freshness.py --print
fi
