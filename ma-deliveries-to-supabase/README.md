# ma-deliveries-to-supabase

ECforce MA の「**配信対象者毎**」CSV（`scenario_message_target_users_*.csv`）を
Supabase `ma_deliveries` に蓄積する。

**1行＝1顧客×1ノードの配信実績。** 集計済みの `calc` シート（= `newsletter_rows`）では
日×シナリオ×テンプレートの合計しか分からないが、こちらは顧客番号が入っているため
**顧客ごとに何通届いたか**を数えられる。オプトアウト（`newsletter_optouts`）との
突合キーも顧客番号。

## データ

- 出所: MA管理画面 → 各シナリオのレポート → 「配信対象者毎」でCSVダウンロード
  - シナリオ1本につき1ファイル。期間はシナリオ開始〜前日で指定する
  - 置き場: Google Drive フォルダ `1onjS6IBW75WHlTF7ThCOB-_1YNqsI3-M`
- 列（CSVヘッダ名で引く。位置依存にしない）

  | CSV | DB | 備考 |
  |---|---|---|
  | シナリオID / シナリオ名 / シナリオ説明 | `scenario_id` / `scenario_name` / `scenario_desc` | |
  | セグメント | `segment` | |
  | ノードID | `node_id` | シナリオ内の配信ノード |
  | 配信日時 | `delivered_at` | JST表記 → `+09:00` を付けて timestamptz |
  | 配信方法 / テンプレート名 / 件名 | `delivery_method` / `template_name` / `subject` | |
  | 顧客ID / 顧客番号 | `customer_id` / `customer_code` | 突合は**顧客番号** |
  | 配信ステータス | `delivery_status` | `完了` / `配信不可` / `スキップ` |
  | 開封有無 / クリック有無 / 自動開封有無 | `opened` / `clicked` / `auto_opened` | 有→true, 無→false, 空→null |
  | 最終クリックURL | `last_click_url` | |
  | 受注有無 / 受注ID / 受注番号 / 受注金額 / 受注数 / 受注日 / 受注商品コード | `ordered` / `order_id` / `order_code` / `order_amount` / `order_count` / `order_date` / `order_product_code` | |

- ユニークキー: `(node_id, customer_code, delivered_at)`。同じ期間を再エクスポートしても
  二重計上しない（upsert・後勝ち）。

## 使い方

```bash
python3 run.py                      # config.yml の csv_dir を取り込み
python3 run.py --csv-dir ./some/dir # ディレクトリを指定
python3 run.py --dry-run            # 投入せず件数・内訳のみ
```

## テーブル作成（初回のみ・Supabase SQL Editor）

`service_role` キーでは DDL を実行できないため手動。

```sql
create table if not exists public.ma_deliveries (
  id                 bigint generated always as identity primary key,
  scenario_id        text,
  scenario_name      text,
  scenario_desc      text,
  segment            text,
  node_id            text        not null,
  delivered_at       timestamptz not null,
  delivery_date      date        not null,
  delivery_method    text,
  template_name      text,
  subject            text,
  customer_id        text,
  customer_code      text        not null,
  delivery_status    text,
  opened             boolean,
  clicked            boolean,
  last_click_url     text,
  ordered            boolean,
  order_id           text,
  order_code         text,
  order_amount       integer     not null default 0,
  order_count        integer     not null default 0,
  auto_opened        boolean,
  order_date         date,
  order_product_code text,
  source_file        text,
  synced_at          timestamptz not null default now(),
  unique (node_id, customer_code, delivered_at)
);

alter table public.ma_deliveries enable row level security;

create index if not exists ma_deliveries_customer_idx
  on public.ma_deliveries (customer_code, delivered_at);
create index if not exists ma_deliveries_date_idx
  on public.ma_deliveries (delivery_date);
create index if not exists ma_deliveries_template_idx
  on public.ma_deliveries (template_name, delivery_date);
```

## 定期実行はしない

CSVのエクスポートがMA管理画面の手作業なので、cronには載せない。
新しくエクスポートしたらCSVを置いて `run.py` を回す。

## 注意

- **MAの保持期間は約13ヶ月**。2026-11時点のエクスポートは 2025-10 より前が入っていない。
  顧客の最初の配信まで履歴が揃わない場合、「累計何通目」を断定しない。
- `配信不可` `スキップ` は**届いていない**。受信通数に数えるときは
  `delivery_status = '完了'` で絞る。
- `開封有無` にはbotによる自動開封が混ざる。`auto_opened` を併せて見る。
- **Driveコネクタ経由は1ファイル10MBまで。** これで2026-11-16エクスポートの22ファイルのうち
  **10MB超の3ファイル（40.5MB / 26.2MB / 11.4MB・計215,329行）が取り込まれず**、
  オプトアウト8,589人との一致率が25%しか出ない原因になっていた。
  **Drive APIにはこの制限が無いので `fetch_drive.py` で落とす。**

      /usr/bin/python3 fetch_drive.py --min-mb 10   # 10MB超だけ取得
      /usr/bin/python3 fetch_drive.py               # csv/ に無いものを全部

  認証は `meta-ads-to-sheets/credentials.json` のサービスアカウント
  （`sheets-writer@meta-ads-reporter-487515...`）。このフォルダの閲覧権限は付与済みで、
  **追加の共有設定は要らない**。`csv/` は顧客番号を含むので gitignore 対象。

## 取り込み経路（2026-12-18に変更）

**配信実績の正は `ma_raw` タブ**（同じスプレッドシートの、解除分析が見ているもの）。
api-server の `/newsletter/sync`（画面の「スプレッドシートから更新」）が
`calc` / オプトアウトリスト と一緒に `ma_deliveries` へ入れる。
実装は `artifacts/api-server/src/lib/ma-raw-row.ts`（解析・単体試験あり）と
`ma-raw-sheets.ts`（取得と投入）。

Driveに置かれたCSVを読む `fetch_drive.py` + `run.py` は**過去分のバックフィル用に残す**。
2026-11-16を最後に設置が止まり、`ma_raw` のほうが新しくなったため日次からは外した。

> ⚠️ **MA管理画面への自動ログインはしない。** AbemaTV側の禁止事項。
> MAからのエクスポートは人手で行い、スプレッドシートに貼る。

### 鮮度の見張り

メルマガ解除分析は手作業の更新に依存していて、**止まっても画面はエラーを出さずに
古い数字を出し続ける**。実際に2026-11-12頃から5週間止まり、誰も気づかなかった。
`sync.sh` を launchd（`com.sicks.ma-deliveries-sync`・毎朝7:30）が呼ぶ。

| 見るもの | 遅れの上限 |
|---|---|
| オプトアウトリスト（スプシ手貼り） | 10日 |
| `ma_deliveries`（ma_rawタブ→Supabase） | 12日 |

元の運用が毎週水曜なので、**催促の通知は木曜だけ**（毎日鳴らすと読まれなくなる）。
設定は `.env` の `SLACK_BOT_TOKEN` / `SLACK_CHANNEL_ID`。

> ⚠️ オプトアウトリストの監視には、スプレッドシート
> `1zITxm8hxMkjNYJb7CKqY1B7JzQWvv20N8afMBkZWVbU` を
> `sheets-writer@meta-ads-reporter-487515.iam.gserviceaccount.com` に
> **閲覧者で共有する必要がある**（未共有だと「確認できません」になる）。

### run.py のバックフィル

    /usr/bin/python3 fetch_drive.py       # Driveの新規CSVを csv/ に落とす
    /usr/bin/python3 run.py --only-new    # 前回と名前・サイズが同じファイルは飛ばす

`--only-new` の判定は `.ingested.json`（名前→サイズ）。投入が成功した時だけ更新するので、
途中で落ちたファイルは次回やり直す。
