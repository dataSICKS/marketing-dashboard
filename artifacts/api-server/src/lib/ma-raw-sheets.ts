import { ReplitConnectors } from "@replit/connectors-sdk";
import { createClient } from "@supabase/supabase-js";
import { logger } from "./logger.js";
import { SHEET_NAME, MAX_ROWS, parseMaRawValues } from "./ma-raw-row.js";
export { parseMaRawValues };

/**
 * MA配信実績の生データ（`ma_raw` タブ）を読んで `ma_deliveries` に積む。
 *
 * 元は Drive に置かれた `scenario_message_target_users_*.csv` を
 * `ma-deliveries-to-supabase/run.py` が取り込んでいたが、**その設置が止まると
 * 画面はエラーを出さずに古い数字を出し続ける**。実際に2026-11-16を最後に止まり、
 * 解除側が11月上旬で固まったまま配信側だけ12月まで進んでいた。
 *
 * `ma_raw` は同じ列構成で週次の手作業で貼られており、Drive経由より新しい。
 * 解除分析が見ているスプレッドシートと同じものなので、ここを正にする。
 * 列は**ヘッダ名で引く**（貼り付け位置がずれても壊れないように）。
 */

const SPREADSHEET_ID = "1zITxm8hxMkjNYJb7CKqY1B7JzQWvv20N8afMBkZWVbU";
const UPSERT_BATCH = 500;

export interface MaRawResult {
  /** `ma_deliveries` に入れた一意な行数。 */
  rowCount: number;
  /** 一意キーや配信日時が欠けていて入れなかった行数（空行の数式行を含む）。 */
  skipped: number;
  from: string | null;
  to: string | null;
}

function getSupabaseClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL または SUPABASE_SERVICE_ROLE_KEY が設定されていません");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function fetchMaRawSheet(): Promise<Record<string, unknown>[]> {
  const connectors = new ReplitConnectors();
  const range = `${SHEET_NAME}!A1:AD${MAX_ROWS}`;
  const response = await connectors.proxy(
    "google-sheet",
    `/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(range)}`,
    { method: "GET" }
  );

  const data = (await response.json()) as { values?: string[][] };
  const rows = parseMaRawValues(data.values ?? []);
  logger.info({ rowCount: rows.length }, "Fetched ma_raw deliveries from Google Sheets");
  return rows;
}

export async function upsertMaRawRows(
  rows: Record<string, unknown>[],
  syncedAt: string
): Promise<MaRawResult> {
  // 同じ期間を貼り直しても二重計上しないよう、取り込み前に一意キーで畳む（後勝ち）
  const unique = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    unique.set(`${r.node_id}|${r.customer_code}|${r.delivered_at}`, { ...r, synced_at: syncedAt });
  }
  const list = [...unique.values()];
  const dates = list.map((r) => String(r.delivery_date)).sort();

  const supabase = getSupabaseClient();
  for (let i = 0; i < list.length; i += UPSERT_BATCH) {
    const batch = list.slice(i, i + UPSERT_BATCH);
    const { error } = await supabase
      .from("ma_deliveries")
      .upsert(batch, { onConflict: "node_id,customer_code,delivered_at" });
    if (error) {
      logger.error({ error, at: i }, "Supabase ma_deliveries upsert failed");
      throw new Error(`ma_deliveries への投入に失敗しました: ${error.message}`);
    }
  }

  return {
    rowCount: list.length,
    skipped: rows.length - list.length,
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
  };
}
