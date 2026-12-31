/**
 * `ma_raw` タブ（MA配信実績の生データ）の1行を `ma_deliveries` の列に写す。
 *
 * **何も import しない。** 単体で試験できるようにしておく（`ma-deliveries-row.ts` と同じ作法）。
 * 列は**ヘッダ名で引く**。貼り付け位置がずれても壊れないようにするため。
 */

export const SHEET_NAME = "ma_raw";
/** タブの実体は6千行台。空行に数式が残っていて `配信年月` だけ `1899/12` になる行がある。 */
export const MAX_ROWS = 50000;

/** スプシのヘッダ名 → DBの列名。`run.py` の COLUMNS と同じにしておく。 */
const COLUMNS: Record<string, string> = {
  シナリオID: "scenario_id",
  シナリオ名: "scenario_name",
  シナリオ説明: "scenario_desc",
  セグメント: "segment",
  ノードID: "node_id",
  配信日時: "delivered_at",
  配信方法: "delivery_method",
  テンプレート名: "template_name",
  件名: "subject",
  顧客ID: "customer_id",
  顧客番号: "customer_code",
  配信ステータス: "delivery_status",
  開封有無: "opened",
  クリック有無: "clicked",
  最終クリックURL: "last_click_url",
  受注有無: "ordered",
  受注ID: "order_id",
  受注番号: "order_code",
  受注金額: "order_amount",
  受注数: "order_count",
  自動開封有無: "auto_opened",
  受注日: "order_date",
  受注商品コード: "order_product_code",
};

const BOOL_COLS = ["opened", "clicked", "ordered", "auto_opened"] as const;
const INT_COLS = ["order_amount", "order_count"] as const;
const REQUIRED_HEADERS = ["ノードID", "顧客番号", "配信日時"];

/** 有/無 → true/false。空欄やそれ以外は null（不明を false と断定しない）。 */
function parseBool(value: string): boolean | null {
  const v = value.trim();
  if (v === "有") return true;
  if (v === "無") return false;
  return null;
}

function parseInt10(value: string): number {
  const v = value.trim().replace(/,/g, "");
  if (!v) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

/** MAの表記はJST。timestamptz に入れるのでオフセットを明示する。 */
const JST = "+09:00";

/**
 * シリアル値（`46231` `46231.39`）→ JSTの日時。
 * このスプシは書式が外れたセルを数値で返すことが実際にある（`newsletter_rows` に4件混入した）。
 */
function fromSerial(value: string): string | null {
  if (!/^\d{4,6}(\.\d+)?$/.test(value)) return null;
  const serial = Number(value);
  // Sheetsの起点は 1899-12-30。日付部分と時刻部分に分けて組み立てる
  const days = Math.floor(serial);
  const ms = Math.round((serial - days) * 86400) * 1000;
  const base = Date.UTC(1899, 11, 30) + days * 86400000 + ms;
  const d = new Date(base);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}${JST}`;
}

/** `2026/11/4 9:21` `2026-11-04 09:21:05` `46231.39` → `2026-11-04T09:21:00+09:00`。 */
function parseDateTime(value: string): string | null {
  const serial = fromSerial(value.trim());
  if (serial) return serial;
  const v = value.trim().replace(/\//g, "-");
  const m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const [, y, mo, d, hh, mi, ss] = m;
  const p = (s: string | undefined, n = 2) => (s ?? "0").padStart(n, "0");
  return `${y}-${p(mo)}-${p(d)}T${p(hh)}:${p(mi)}:${p(ss)}${JST}`;
}

function parseDate(value: string): string | null {
  const dt = parseDateTime(value);
  return dt ? dt.slice(0, 10) : null;
}

/**
 * 1行目をヘッダとして `ma_raw` の値を `ma_deliveries` の列に写す。
 * Supabaseもコネクタも読み込まないので単体で試験できる。
 */
export function parseMaRawValues(values: string[][]): Record<string, unknown>[] {
  if (values.length < 2) return [];

  const header = (values[0] ?? []).map((h) => (h ?? "").trim());
  const missing = REQUIRED_HEADERS.filter((h) => !header.includes(h));
  if (missing.length > 0) {
    throw new Error(`ma_raw に必須列がありません: ${missing.join(", ")}（見つかった列: ${header.join(", ")}）`);
  }
  const indexOf = new Map(header.map((name, i) => [name, i]));

  const rows: Record<string, unknown>[] = [];
  for (const raw of values.slice(1)) {
    const rec: Record<string, unknown> = {};
    for (const [jp, col] of Object.entries(COLUMNS)) {
      const i = indexOf.get(jp);
      rec[col] = i === undefined ? "" : (raw[i] ?? "").trim();
    }
    // 一意キーか配信日時が欠けた行は入れない（空行に数式だけ残った行がここで落ちる）
    if (!rec.node_id || !rec.customer_code) continue;
    const deliveredAt = parseDateTime(String(rec.delivered_at ?? ""));
    if (!deliveredAt) continue;

    rec.delivered_at = deliveredAt;
    rec.delivery_date = deliveredAt.slice(0, 10);
    rec.order_date = parseDate(String(rec.order_date ?? ""));
    for (const c of BOOL_COLS) rec[c] = parseBool(String(rec[c] ?? ""));
    for (const c of INT_COLS) rec[c] = parseInt10(String(rec[c] ?? ""));
    rec.source_file = SHEET_NAME;
    rows.push(rec);
  }
  return rows;
}
