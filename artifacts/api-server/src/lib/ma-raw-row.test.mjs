import assert from "node:assert/strict";
import { test } from "node:test";

import { parseMaRawValues } from "./ma-raw-row.ts";

/** 実際の `ma_raw` タブのヘッダ（2026-12-18 時点）。 */
const HEADER = [
  "配信年月", "配信月週", "配信日", "配信カウント", "開封カウント", "クリックカウント",
  "CVチェック", "シナリオID", "シナリオ名", "シナリオ説明", "セグメント", "ノードID",
  "配信日時", "配信方法", "テンプレート名", "件名", "顧客ID", "顧客番号", "配信ステータス",
  "開封有無", "クリック有無", "最終クリックURL", "受注有無", "受注ID", "受注番号",
  "受注金額", "受注数", "自動開封有無", "受注日", "受注商品コード",
];

/** 実データ。末尾の空セルはSheets APIが省くので、行の長さがヘッダより短い。 */
const REAL_ROW = [
  "2026/11", "11月2W", "2026/11/04", "1", "0", "0", "0",
  "90beb230-ee62-4906-83f1-55e70d9be624", "ステップ_共通_スタートガイド_260713", "",
  "定期作成日7日前", "f526521c-c195-4a92-bf76-cc14faa4a29f", "2026/11/4 9:21", "メール",
  "メルマガ_スタートガイド_1通目_20260616", "【保存版】{{lastName}}様、HaRENOを120%で使うスタートガイド",
  "250309", "e8803b1d5c", "完了", "無", "無", "", "無", "", "", "0", "0", "有",
];

test("実データ1行をma_deliveriesの列に写す", () => {
  const [row] = parseMaRawValues([HEADER, REAL_ROW]);
  assert.equal(row.node_id, "f526521c-c195-4a92-bf76-cc14faa4a29f");
  assert.equal(row.customer_code, "e8803b1d5c");
  // 1桁の月日・秒なしでもゼロ埋めしてJSTのオフセットを付ける
  assert.equal(row.delivered_at, "2026-11-04T09:21:00+09:00");
  assert.equal(row.delivery_date, "2026-11-04");
  assert.equal(row.delivery_method, "メール");
  assert.equal(row.delivery_status, "完了");
  assert.equal(row.template_name, "メルマガ_スタートガイド_1通目_20260616");
  assert.equal(row.opened, false);
  assert.equal(row.auto_opened, true);
  assert.equal(row.order_amount, 0);
  // 行が短くて存在しない末尾の列は null（空文字をそのまま日付に入れない）
  assert.equal(row.order_date, null);
  assert.equal(row.source_file, "ma_raw");
});

test("空行に数式だけ残った行は落とす", () => {
  const ghost = ["1899/12"];
  const rows = parseMaRawValues([HEADER, ghost, REAL_ROW]);
  assert.equal(rows.length, 1);
});

test("書式が外れて数値で返るセルも日時として読む", () => {
  const serial = [...REAL_ROW];
  serial[12] = "46231.39097222222"; // 2026-07-28 09:23 相当
  const [row] = parseMaRawValues([HEADER, serial]);
  assert.equal(row.delivery_date, "2026-07-28");
  assert.ok(String(row.delivered_at).endsWith("+09:00"));
});

test("有無が空欄なら不明のまま（falseと断定しない）", () => {
  const blank = [...REAL_ROW];
  blank[19] = "";
  const [row] = parseMaRawValues([HEADER, blank]);
  assert.equal(row.opened, null);
});

test("届かなかった行も写す（除外はclassifyDeliveryRow側の責任）", () => {
  const undelivered = [...REAL_ROW];
  undelivered[18] = "配信不可";
  const [row] = parseMaRawValues([HEADER, undelivered]);
  assert.equal(row.delivery_status, "配信不可");
});

test("顧客番号が欠けた行は落とす", () => {
  const broken = [...REAL_ROW];
  broken[17] = "";
  assert.equal(parseMaRawValues([HEADER, broken]).length, 0);
});

test("必須列が無いヘッダは落とさず止める", () => {
  const header = HEADER.filter((h) => h !== "顧客番号");
  assert.throws(() => parseMaRawValues([header, REAL_ROW]), /顧客番号/);
});

test("ヘッダだけ・空は空配列", () => {
  assert.deepEqual(parseMaRawValues([HEADER]), []);
  assert.deepEqual(parseMaRawValues([]), []);
});
