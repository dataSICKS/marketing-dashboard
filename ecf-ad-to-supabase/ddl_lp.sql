-- ECforceのLPごと（広告URLごと）のアクセス数・CV数。全媒体ぶん。
-- 出所: LINE実績レポートの GAS_IR_RAW_ECF タブ（BigQuery連携・**40日ローリング**）。
-- 窓から外れた日はシートから消えるため、run_lp.py が日付単位の DELETE→INSERT で履歴を貯める。
--
-- 既存の ecf_ad_access_cv（BQ_ECF_広告集計・18種）はこれの部分集合。
-- 2026-12-07に41日間626組で access_count / cv_order が100%一致することを確認済み。
create table if not exists public.ecf_lp_access_cv (
  ad_url               text not null,
  ad_date              date not null,
  ad_url_group_name    text,          -- 媒体グループ（奇跡の歯ブラシ/FB広告 など）
  device               text,          -- 現状すべて「合計」
  access_count         integer not null default 0,
  cv_order             integer not null default 0,   -- 受注ベースCV
  cv_payment           integer not null default 0,   -- 決済ベースCV
  cv_up_sell           integer not null default 0,
  cv_thanks_up_sell    integer not null default 0,
  cv_thanks_cross_sell integer not null default 0,
  order_amount         numeric not null default 0,
  sales_amount         numeric not null default 0,
  cost                 numeric not null default 0,   -- ⚠️ 現状すべて0（BQ側の出力設定）
  synced_at            timestamptz,
  primary key (ad_url, ad_date)
);
create index if not exists idx_ecf_lp_access_cv_date on public.ecf_lp_access_cv (ad_date);
create index if not exists idx_ecf_lp_access_cv_group on public.ecf_lp_access_cv (ad_url_group_name, ad_date);
