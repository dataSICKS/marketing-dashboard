# CODE — marketing-dashboard

## ディレクトリ構成（モノレポ）

```
marketing-dashboard/
├── package.json                # ルート。pnpm 強制(preinstall)、build/typecheck スクリプト
├── pnpm-workspace.yaml         # ワークスペース定義 + catalog 依存
├── tsconfig.base.json / tsconfig.json
├── .replit                     # Replit 実行環境（nodejs-24/python-3.11/postgresql-16）
│
├── clarity-heatmap-export/     # [Python] Clarity ヒートマップ日次収集
│   ├── export.py               # 前日/指定日のスクロールヒートマップ取得 → Storage
│   ├── backfill.py             # 期間一括（--dry-run 対応、取得済みはスキップ）
│   ├── save_session.py         # 初回：手動ログイン → 永続プロファイル/storage_state.json
│   ├── config.yml              # ★秘匿（gitignore）: pages/devices/exclude_keywords/supabase
│   ├── requirements.txt        # playwright, PyYAML, requests
│   ├── chrome_profile/         # ★Playwright 永続プロファイル（gitignore）
│   ├── downloads/ logs/        # 成果物・cron ログ（gitignore）
│   └── README.md
│
├── ecf-ad-to-supabase/         # [Python] ECforce 広告集計 → ecf_ad_access_cv
│   ├── config.yml              # ★秘匿: sheet.csv_url / supabase.{url,service_role_key,table}
│   ├── logs/                   # cron ログ
│   └── (run.py) ※現在 working tree に欠落。cron は run.py を呼ぶ → OPERATIONS.md 参照
│
├── amazon-seller-to-supabase/  # [Python] セッション保存のみ（本取込未実装）
│   ├── save_session.py         # Amazon Seller Central 手動ログイン → 永続プロファイル
│   ├── requirements.txt        # playwright, pyotp, PyYAML, requests
│   └── storage_state.json / chrome_profile/ / logs/
│
├── artifacts/
│   ├── api-server/             # [TS] Express 5 API
│   │   ├── build.mjs           # esbuild バンドル → dist/index.mjs
│   │   └── src/
│   │       ├── index.ts        # PORT 検証 → listen
│   │       ├── app.ts          # express + cors + pino-http、router を /api にマウント
│   │       ├── routes/         # health / newsletter / ltv / efo / clarity / campaigns / settings
│   │       └── lib/            # *-sheets(Sheets取得) / *-supabase(DB) / *-aggregate(集計)
│   │                           # newsletter-cache(インメモリ) / settings-storage / logger
│   ├── dashboard/              # [TS] React + Vite フロント
│   │   └── src/
│   │       ├── App.tsx         # wouter ルート定義（/ /efo /campaigns /settings）
│   │       ├── pages/          # dashboard / efo / campaigns / settings / not-found
│   │       └── components/     # Layout(サイドバー) / DateRangePicker / ui(shadcn) 他
│   └── mockup-sandbox/         # モック（本番外）
│
├── lib/
│   ├── api-spec/               # openapi.yaml（契約 source of truth）+ orval.config
│   ├── api-zod/                # 生成: Zod スキーマ
│   ├── api-client-react/       # 生成: React Query フック + custom-fetch
│   └── db/                     # Drizzle 雛形（現状ほぼ空）
│
└── scripts/                    # ワークスペーススクリプト（post-merge 等）
```

## API サーバー モジュール解説

- `src/index.ts` — `PORT` 環境変数必須（未設定/不正なら throw）。`app.listen`。
- `src/app.ts` — `cors()` 全許可、`express.json()`、`cookie-parser`（署名付き）、`pino-http`。全ルータを `/api` プレフィックスにマウント。
- `src/routes/index.ts` — health/auth を**認証なし**でマウントしたあと `requireAuth` を1行挟み、
  それより下に newsletter/ltv/efo/clarity/campaigns/settings を置く。
  **新しいデータルートは必ず `requireAuth` より下に足す**（上に書くと素通しになる）。

### routes（すべて `/api` 配下）

| ルート | メソッド | 概要 |
|---|---|---|
| `/healthz` | GET | ヘルスチェック（**認証なし**・Replitの死活監視用） |
| `/auth/config` | GET | 設定済みか・不足env名・許可ドメイン（**認証なし**） |
| `/auth/me` | GET | 現在の段階（`unauthenticated`/`totp_setup`/`totp_required`/`active`） |
| `/auth/google/start` | GET | Googleの同意画面へ302。state/PKCEを署名付きCookieに置く |
| `/auth/google/callback` | GET | コード交換 → ドメイン判定 → **totp_pending** のセッションを作る |
| `/auth/totp/enroll` | POST | 仮シークレット発行（登録確定は6桁コードが通ってから） |
| `/auth/totp/verify` | POST | 6桁コード検証。初回だけバックアップコードを返す |
| `/auth/backup-code/verify` | POST | バックアップコード（使い捨て）で二要素を通す |
| `/auth/backup-codes/regenerate` | POST | バックアップコードの作り直し（active のみ） |
| `/auth/logout` | POST | セッション失効（`all: true` で全端末） |
| `/newsletter/sync` | POST | Google Sheets `calc` を再取得 → Supabase upsert → キャッシュ更新 |
| `/newsletter/data` | GET | 集計データ（groupBy, dateFrom/To, segment, compareFrom/To） |
| `/newsletter/change-events` | GET | テンプレ/件名の変更イベント |
| `/newsletter/segments` | GET | 利用可能セグメント一覧 |
| `/efo/sync` | POST | EFO 集計 Sheets を Supabase へ |
| `/efo/filters` | GET | EFO フィルタ候補 |
| `/efo/data` | GET | EFO CVR レポート（groupBy, profileName, adCode） |
| `/efo/presets` | GET/POST | フィルタプリセット（`efo_presets`） |
| `/clarity/files` | GET | Storage の日付フォルダ/adCode 一覧（`date` 省略時は日付一覧） |
| `/clarity/scroll` | GET | `date`+`adCode` の CSV をパースし depth×visitors と PV を返す |
| `/campaigns` | GET/POST | 施策一覧/作成 |
| `/campaigns/{id}` | PUT/DELETE | 施策更新/削除 |
| `/settings` | GET/PUT | `clarityTargetUrls` の取得/更新（Storage `app-settings/config.json`） |
| `/ltv/optout-analysis` | GET | 顧客単位の解除タイミング（購入月×解除日×配信記録）。絞り込み・ページングあり |
| `/ltv/optout-analysis/refresh` | POST | 解除履歴と配信実績のスナップショットだけ再取得（購入データは更新しない） |
| `/ltv/optout-mail-analysis` | GET | 配信と解除の関係（通目別ハザード/ノード別/間隔別/LTVコホート/一斉配信の反応）。`minEvents` で表示下限、`scenarioKind`（既定 `step`）と `scenarios` で対象を絞る |
| `/line/sync` | POST | LINE実績レポートのシートを読み直して3テーブルへ。検算に合わない行も返す |
| `/line/data` | GET | 経路ゾーン別の友だち数・新規・ブロック・LPアクセス・CV（`grain` 日/週/月） |
| `/line/deliveries` | GET | 配信（メッセージパック）別・セグメント別のCV。開封率・CTRは出せない |

### lib（サーバー）

- `newsletter-sheets.ts` — Replit Connectors 経由で Sheet `1zITxm8...` の `calc!A2:L` を取得しパース。
  **`MAX_ROWS` は実際の行数より余裕を持たせる**。2026-11時点で `calc` は13,339行あり、上限10,000では後ろが切れて
  テンプレート別の配信数が実際より少なく出ていた（「クロス_やわらかめ_新登場」で約3,400通不足）。
- `newsletter-supabase.ts` — `newsletter_rows` へ 500 件バッチ upsert（ユニークキーで重複除去・後勝ち）/ 全件 fetch。
- `newsletter-aggregate.ts` — day/week/month/scenario/template 集計、比較(before/after)マージ、マトリクス生成。
  `MatrixMetric` に `optoutCount` を含むが、**配信行からは計算できず `metrics` では指定できない**。
  `computeMatrixData` に `optoutByPeriod` が渡されたときだけ `OPTOUT_SERIES_KEY`（`オプトアウト（全体）`）という
  専用系列を1本足す。ルート側のスイッチは `metrics` ではなく `includeOptout=true`。
- `newsletter-optout-sheets.ts` — Sheet `1zITxm8...` の `20260101以降のオプトアウトリスト!A2:B` を取得。`YYYY/MM/DD`→ISOへ正規化し、日付か顧客番号が欠けた行は捨てる。
- `newsletter-optout-supabase.ts` — `newsletter_optouts` へ 500 件バッチ upsert（`optout_date,customer_code` で重複除去）/ 全件 fetch。
- `newsletter-optout-aggregate.ts` — day/week/month 集計と期間比較マージ。**期間ラベルの流儀が2つあるので混同しない**。
  - `periodLabel` … calc シートの「配信月週」表記（週＝`9月2W`、月初から7日区切り）。`GET /newsletter/optout` の `items` 用。
  - `optoutCountsByPeriod` … `newsletter-aggregate.ts` の `newsletterPeriod` をそのまま使う（週＝月曜日の日付）。
    オプトアウトを**指標の1つ**としてトレンド/マトリクスに重ねるときはこちら。ラベルが一致しないと突き合わせできない。
- `newsletter-cache.ts` — プロセス内キャッシュ（get/set）。
- `newsletter-optout-source.ts` — オプトアウト行の取得口（cache→Supabase→Sheets）。**メルマガ分析とLTV分析の両方から使う**ためルートではなく lib に置く。
- `ltv-sheets.ts` / `ltv-supabase.ts` / `ltv-cache.ts` / `ltv-aggregate.ts` — LTV分析。
  シートは `RAW_定期ID別購入商品_LTV95_180_365` を**ヘッダー名で**読む（BQのSELECTに列が増えても壊れないように）。
  集計は初回購入月 × 内訳（`LtvSplitBy`）で、**定期1件あたりの平均**を円単位に丸める。
  オプトアウト軸は `customer_code` で `newsletter_optouts` と突き合わせる。
- `ma-deliveries-row.ts` — `ma_deliveries` の1行を配信イベントに変換する**純粋関数のみ**（実行時importなし＝ローカルで試験できる）。
  「届いた1通」の定義がここ1箇所にある: **配信方法が「メール」かつ配信ステータスが「完了」**。
  `配信不可`/`スキップ`/LINE は受信通数に数えない。
- `ma-deliveries-supabase.ts` — `ma_deliveries` を1,000件ずつページングで全件読み、`DeliverySnapshot` を返す。
  行の判定は `ma-deliveries-row.ts` に委ねる。**日付までしか持たない**（解除日が日単位の推定値で、同日内の前後を判定できないため）。
- `ltv-optout-sources.ts` — 解除履歴（元シート `20260101以降のオプトアウトリスト`）と配信実績（**Supabase `ma_deliveries`**）の
  読み取りスナップショット（TTL 10分・single-flight）。
  **元シートの `ma_raw` タブは使わない**（MA管理画面からの直近エクスポートが貼られるだけで、
  2026-11時点で2,000行台＝集計側の1%程度しか覆わず、顧客ごとの通数を数えられない）。
- `ltv-optout-analysis.ts` — 顧客単位の解除タイミング集計。購入月との月差・解除前日までの配信記録数・同日配信を別に扱う。
- `optout-mail-analysis.ts` — 配信×解除のハザード集計。約束事は3つ。
  - **解除日当日と以降の配信は分子からも分母からも外す**（解除日は推定日で、同日内の前後が分からない）。
  - **コホートは `optoutDataFrom`（= 2025-12-31）以降に初めて配信された顧客だけ**。
    それ以前から配信が始まっている顧客は「解除したのに記録に出てこない」可能性があり、残すと継続側に混ざる。
    この日は抽出条件として分かっている値をルートから渡す（観測された最小の解除日で代用すると、
    解除が遅い抽出のときに全員が除外される）。
  - **どの表も分母を持つ**。件数だけでは配信の多いテンプレートが常に悪く見える。
  - **一斉配信を混ぜない**（既定はステップ配信のみ）。種別の判定は `ma-scenario-kind.ts`。
  - **一括処理の日のオプトアウトを外す**（`BULK_OPTOUT_DATES`）。ハザードからもLTV比較からも外す。
    片方だけ外すと数が合わなくなるため、1箇所で一律に落とす。
  `coverageAgainstAggregate` は個票が集計側の何割を覆っているかと、**書き出し直すべきシナリオ**を出す。
  - **比較は集計タブにもあるシナリオだけ**で行う。一斉配信や停止済みシナリオは集計タブに載らないので、
    分子に足すと網羅率が100%を超える（実データで140.5%と出て「まだ揃っていません」と矛盾していた）。
    外したぶんは `scenariosNotInAggregate` で画面に出す。
  - **不足はシナリオ単位の差で出す。テンプレート名で突き合わせない。**
    MAでテンプレートを削除すると個票側の名前が「削除されたテンプレート」に化け、
    取り込み済みでも名前が一致せず丸ごと不足と誤検知する
    （スタートガイドメルマガが17,762通あるのに19,458通不足と出ていた。正しくは1,961通）。
  - 集計側のほうが少ないシナリオがある（抽出条件が違う）。**マイナスは不足に数えない。**
- `ma-scenario-kind.ts` — シナリオを一斉配信／ステップ配信に分ける（**実行時importなし＝ローカルで試験できる**）。
  - **判定材料は配信日の広がりだけ**。CSVにもDBにも種別のフラグが無い（`シナリオ説明` は空）。
    3日以内に収まれば一斉配信。**ノード数や「1人あたり通数」では分けられない**
    （ステップにも1ノード・1通/人のシナリオが多数ある）。
  - `blastResponses` は一斉配信を**配信日からの経過日数**で測る。一斉配信には「何通目」が無いため。
    基準線は配信前28日の中央値。**100通未満は測らない**（日々の揺れに埋もれて超過率が暴れる。
    実データのテスト配信2通が29550%になった）。
- `line-sheet-parse.ts` — LINE実績レポートの読み取り（**実行時importなし＝ローカルで試験できる**）。
  - 前半は `日実績` タブの109列。**列は見出し文字列ではなく位置で読む**（見出しにセル内改行があり、
    コスフェス大阪・福岡だけ改行位置が違うため文字列照合が外れる）。代わりに `verifyLineRow` が
    用語タブの恒等式（`人数=残存+ブロック累計` / `全体CV=タグ計+リッチ+他` / `タグ計=経路別合計`）で確認する。
    **崩れたら列ズレか、列を持たない流入経路が増えた合図**なので画面に出す。
  - 後半は配信別（`パラメURL` × `LINE_ECFCV`）。こちらは**ヘッダー名で読む**（列を足す運用なので位置は不安定）。
    識別子は**URLの `?u=` から取り出す**。識別子だけの列は見出しが無く位置がずれる。
    ステップ通数は列が使えなければパック名の丸数字（①②③）から拾う。
- `line-aggregate.ts` — 日/週/月の集計（型importのみなので試験できる）。**ストックとフローを混ぜない**。
  残高（人数・ブロック累計・残存・シナリオ分類数）は期間の**最終日の値**、
  フロー（新規・即ブロック・LPアクセス・CV）は**合計**。率は合計してから割る。週は月曜始まり。
- `line-sheets.ts` — Replit Connectors でシートを読む。**`UNFORMATTED_VALUE` 必須**
  （表示形式だと `50,920` と `2月1日` で返り、桁区切りと年落ちで壊れる）。
  **タブ名はメタデータから末尾一致で解決**する（GASのタブは `GAS_` 接頭辞つき、手作業のタブは無し）。
  返り値に各タブの `sheetId`（URLの `gid`）を含めるので、共有されたリンクとタブを突き合わせられる。
- `line-supabase.ts` — 3テーブルへの保存と全件取得。`line_url_cv` だけ **DELETE→INSERT**
  （0を保存しない作りなので、upsertだと1→0に直ったCVが残る）。
- `efo-sheets.ts` / `efo-supabase.ts` / `efo-aggregate.ts` / `efo-preset-supabase.ts` — EFO 版の Sheets/DB/集計/プリセット。Sheet `1gibjDJns9...` の `raw_efo_access` / `raw_efo_cv` を読む。
- `campaigns-supabase.ts` — `campaigns` の CRUD。
- `settings-storage.ts` — Storage バケット `app-settings` の `config.json` を読み書き。バケット無ければ作成。旧フォーマット `clarityTargetUrl`(単数)→`clarityTargetUrls`(複数) を移行。
- `logger.ts` — pino ロガー（`LOG_LEVEL`）。

#### 認証（`auth-*.ts` / `middlewares/require-auth.ts`）

**実行時importを持たないファイルと持つファイルを意識して分けている。**
`node --experimental-strip-types --test` は `./x.js` を `x.ts` に読み替えないため、
純粋ロジックを実行時importなしのファイルに寄せてテスト可能にしてある。

| ファイル | 役割 | テスト |
|---|---|---|
| `auth-totp.ts` | base32 / TOTP(HMAC-SHA1・30秒・6桁)・otpauth URI。`node:crypto` のみ | ✅ RFC 6238 ベクタ |
| `auth-identity.ts` | id_token の検証・**許可ドメインの完全一致判定**・認可URL組み立て（純粋関数のみ） | ✅ 偽装ドメイン11種 |
| `auth-session.ts` | 段階判定（`sessionState`）・寿命延長・ロック。**時間/回数の定数もここが正** | ✅ |
| `auth-crypto.ts` | AES-256-GCM・HKDF・HMAC・PKCE・バックアップコード生成 | ✅ RFC 7636 ベクタ |
| `auth-config.ts` | env 読み取り・不足検出（`missingAuthEnv`）・許可ドメイン・Cookie名 | — |
| `auth-google.ts` | Googleのトークンエンドポイントとの通信（fetch） | — |
| `auth-store.ts` | drizzle で `dashboard_users` / `dashboard_sessions` を読み書き | — |
| `auth-request.ts` | Cookie読み取り→DB照会→段階判定→寿命延長の合成・Cookie設定 | — |
| `middlewares/require-auth.ts` | `active` 以外を 401 で止める。未設定なら 503 | — |

注意点

- 鍵は用途ごとに HKDF で分ける（暗号化用とHMAC用を兼用しない）。
- `AUTH_ENCRYPTION_KEY` を変えると**既存のTOTP登録が全て復号できなくなる**。
- バックアップコードの消費は `array_remove` の条件付きUPDATE 1文（読んで書き戻すと同じコードを2回使える）。
- `totp_last_used_step` で同じコードの使い回しを弾く（±1ステップの許容と組み合わせる）。

## Clarity 収集ジョブ（`clarity-heatmap-export/export.py`）解説

- `PROJECT_ID = "srj36555ho"`（歯科衛生士 LP の Clarity プロジェクト）。
- `heatmap_url(adcode, date)` — フィルタを URL クエリで直組み。
  - `URL=` に `field;matchtype;value` をカンマ結合してエンコード。
    - **`2;2;<adcode>`** = field=2(閲覧済み URL)・matchtype=2(**を含む**)・広告コード。
    - **`exclude_keywords` の各 kw を `2;3;<kw>`** = matchtype=3(**を含まない**)で除外。
  - 日付: 未指定/`Yesterday` は `date=Yesterday`、指定日は `date=Custom&start=<ms>&end=<ms>`（JST エポック ms）。
  - `heatmapType=1`（スクロール。0 は誤り）。
- `download_one()` — 遷移 → スクロール種別クリック → デバイス選択。「スクロール情報が見つかりませんでした」検知で即スキップ。ダウンロードメニューは **CSV=`[role=menuitem]` / PNG=`[role=button]`**。メニュー再オープンが不安定なためリトライ。
- **現行コードは CSV と PNG の両方をダウンロードする**（`for kind, label in [("csv", ...), ("png", ...)]`）。
  過去 commit 57da8fe で一度 CSV のみに絞ったが、その後 HEAD(cd493ad) で PNG 行が復活している。CSV のみに戻したい場合は下記手順参照。
- `upload_to_supabase()` — `POST /storage/v1/object/{bucket}/{date}/{filename}`、`x-upsert: true`。CSV→`text/csv`、PNG→`image/png`。
- `main()` — `config.yml` の `pages × devices` を総当り。前日(JST)分がデフォルト、`sys.argv[1]` で指定日。

### `backfill.py`

- `python3 backfill.py [start] [end] [--dry-run]`。デフォルト `2026-07-01`〜昨日。
- `is_complete(date)` — Storage の `{date}/` を list し、全 `adCode×device` の CSV が揃っていればスキップ。
- 日付ごとに `export.main()` を `sys.argv=["export.py", date]` で呼ぶ。`--dry-run` は対象日表示のみ。

## 拡張・変更手順

### 1. 新しい API エンドポイントを追加する

1. `lib/api-spec/openapi.yaml` に path/operation/schema を追記（契約が source of truth）。
2. `pnpm --filter @workspace/api-spec run codegen` で `lib/api-zod` と `lib/api-client-react` を再生成。
3. `artifacts/api-server/src/routes/<name>.ts` にハンドラを実装し、`routes/index.ts` に `router.use()` で登録。
4. DB アクセスが要るなら `src/lib/<name>-supabase.ts` を追加（`createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })`）。
5. フロントで生成フック（例 `useGetXxx`）を import して利用。
6. `pnpm run typecheck` で型検証。

### 2. Clarity の対象広告コード / 除外キーワードを変える

1. `clarity-heatmap-export/config.yml` の `clarity.pages`（対象 adCode）を編集。
2. URL に「を含まない」除外を足すなら `clarity.exclude_keywords` に追記（`matchtype=3` で生成される）。
3. 画面に出す adCode の絞り込みは別系統：ダッシュボードの **設定ページ**で `clarityTargetUrls` を保存（Storage `app-settings`）。
4. 手動確認：`python3 export.py 2026-07-19` などで単日実行しログを確認。

### 3. Clarity を CSV のみに戻す（PNG 廃止）

1. `clarity-heatmap-export/export.py` の `download_one()` 内のループを 1 行変更：

```python
    for kind, label in [("csv", "CSV をダウンロード")]:   # CSVのみ（PNGは保存しない）
```

2. 単日実行で PNG が生成されないことを確認。

### 4. 新しい Supabase テーブルへ日次取込ジョブを足す（雛形）

`ecf-ad-to-supabase` を範として、サブディレクトリ + `config.yml` + `run.py`（DELETE→INSERT）+ crontab 行を用意する。

## コピペ雛形

### Supabase Storage への日次アップロード（Python・秘匿値なし）

```python
import yaml, requests
from pathlib import Path

HERE = Path(__file__).parent
CFG = yaml.safe_load(open(HERE / "config.yml"))
SB = CFG["supabase"]  # url / service_role_key / storage_bucket は config.yml から

def upload(path: Path, date_str: str) -> bool:
    base = SB["url"].rstrip("/")
    obj = f"{date_str}/{path.name}"
    ct = "text/csv" if path.suffix == ".csv" else "application/octet-stream"
    r = requests.post(
        f"{base}/storage/v1/object/{SB['storage_bucket']}/{obj}",
        headers={"apikey": SB["service_role_key"],
                 "Authorization": f"Bearer {SB['service_role_key']}",
                 "Content-Type": ct, "x-upsert": "true"},
        data=path.read_bytes(), timeout=120)
    return r.status_code in (200, 201)
```

### DELETE→INSERT 冪等取込（Python・REST・秘匿値なし）

```python
import requests

def replace_rows(sb, table, rows):
    """sb = {'url','service_role_key'} を config.yml から読む想定。
    Sheet に出ている全期間を毎回入れ替える（冪等）。"""
    base = sb["url"].rstrip("/")
    h = {"apikey": sb["service_role_key"],
         "Authorization": f"Bearer {sb['service_role_key']}",
         "Content-Type": "application/json"}
    # DELETE 全件（id>0 等の条件を付ける）
    requests.delete(f"{base}/rest/v1/{table}?id=gt.0", headers=h, timeout=60)
    # INSERT（バッチ）
    for i in range(0, len(rows), 500):
        requests.post(f"{base}/rest/v1/{table}",
                      headers={**h, "Prefer": "return=minimal"},
                      json=rows[i:i+500], timeout=120)
```

### Express + Supabase ルート（TS・Service Role）

```ts
import { Router, type IRouter } from "express";
import { createClient } from "@supabase/supabase-js";

const router: IRouter = Router();

function supa() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase credentials not configured");
  return createClient(url, key, { auth: { persistSession: false } });
}

router.get("/example", async (req, res): Promise<void> => {
  try {
    const { data, error } = await supa().from("some_table").select("*");
    if (error) throw error;
    res.json({ rows: data });
  } catch (err) {
    req.log.error({ err }, "Failed");
    res.status(500).json({ error: "取得に失敗しました" });
  }
});

export default router;
```
