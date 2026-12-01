-- LINY APIから取り込む3テーブル。friend_id はLINY内部のID。
-- 氏名・LINEのuid・メモは保存しない（分析に使わない個人情報を置かないため）。

create table if not exists liny_tag (
  tag_id    bigint primary key,
  name      text not null,
  folder    text,
  synced_at timestamptz not null
);

create table if not exists liny_friend (
  friend_id      bigint primary key,
  created_at     timestamptz not null,   -- 友だち追加日時。シナリオのDay0の起点
  is_blocked     boolean not null,
  display_status text,                   -- normal / block / hide
  synced_at      timestamptz not null
);
create index if not exists liny_friend_created_at_idx on liny_friend (created_at);
create index if not exists liny_friend_blocked_idx on liny_friend (is_blocked);

create table if not exists liny_friend_tag (
  friend_id   bigint not null,
  tag_id      bigint not null,
  attached_at timestamptz,               -- そのタグが付いた日時。工程の到達日になる
  primary key (friend_id, tag_id)
);
create index if not exists liny_friend_tag_tag_idx on liny_friend_tag (tag_id);
create index if not exists liny_friend_tag_attached_idx on liny_friend_tag (attached_at);

-- タグ付与の履歴（追記専用）。liny_friend_tag は「今の状態」、こちらは「観測した全部」。
-- 3つの欠損を防ぐために分けている。
--   1. LINY側は (友だち, タグ) ごとに最新の attached_at しか返さない
--      → 2回目の購入や定期の再開で初回の日付が上書きされて消える
--   2. 属性判定タグは排他で入れ替わる（定期あり/定期無しの同時保有は51,237人中11人）
--      → 外れたタグの履歴が毎日の全消しで消える
--   3. LINYから削除された友だちは /friends に出てこない
--      → liny_friend はupsertで人が残るのに、タグ側だけ歯抜けになり古いコホートのCVRが過大になる
-- 一度入れた行は決して更新しない（resolution=ignore-duplicates で入れる）。
create table if not exists liny_tag_event (
  friend_id     bigint not null,
  tag_id        bigint not null,
  attached_at   timestamptz not null,
  first_seen_at timestamptz not null,   -- 初めて観測した日。上書きしない
  primary key (friend_id, tag_id, attached_at)
);
create index if not exists liny_tag_event_tag_idx on liny_tag_event (tag_id, attached_at);
create index if not exists liny_tag_event_friend_idx on liny_tag_event (friend_id);
