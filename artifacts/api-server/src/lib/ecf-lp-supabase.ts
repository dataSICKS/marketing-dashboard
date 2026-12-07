import { createClient } from "@supabase/supabase-js";
import { logger } from "./logger.js";

/**
 * ECforceの**LPごと（広告URLごと）のアクセス数とCV数**。全媒体ぶん。
 * CVRレポートとLINE配信実績の両方がここを見る。
 *
 * 2つのテーブルを重ねて1つの窓口にする。
 *   - `ecf_lp_access_cv`  … GAS_IR_RAW_ECF 由来。**359種・19列**。2026-10-22以降
 *   - `ecf_ad_access_cv`  … BQ_ECF_広告集計 由来。**18種・4列**。2026-05-15以降の履歴がある
 *
 * **同じ (ad_url, ad_date) は新しい方を採る。** 重なる687組で access_count と cv_order が
 * 100%一致することを2026-12-07に確認済みなので、どちらを採っても値は同じ。
 * それ以前（2026-05-15〜10-21）は旧テーブルにしか無いため、落とさずに残す。
 *
 * ⚠️ 新テーブルの元シートは**40日ローリング**。履歴は `ecf-ad-to-supabase/run_lp.py` が
 * 日次で貯めている。止まると前に伸びなくなる。
 */

export interface EcfLpRow {
  adUrl: string;
  /** YYYY-MM-DD */
  adDate: string;
  /** 媒体グループ（`奇跡の歯ブラシ/FB広告` など）。旧テーブル由来の行では null */
  adUrlGroupName: string | null;
  accessCount: number;
  /** 受注ベースCV。旧テーブル由来の行では 0（旧は cv_count を持つが読んでいない） */
  cvOrder: number;
  /** 決済ベースCV。旧テーブル由来の行では null */
  cvPayment: number | null;
  /** どちらのテーブルから来たか。画面で範囲を説明するのに使う */
  source: "lp" | "legacy";
}

/** Supabaseは1回のリクエストで1000行までしか返さない。必ずページングする。 */
const PAGE = 1000;

function client() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL または SUPABASE_SERVICE_ROLE_KEY が設定されていません");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

async function pageAll(table: string, columns: string): Promise<Record<string, unknown>[]> {
  const supabase = client();
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select(columns)
      .order("ad_date", { ascending: true }).range(from, from + PAGE - 1);
    if (error) {
      logger.error({ error, table }, "Supabase ECforce LP read failed");
      throw new Error(`${table} の読み取りに失敗しました: ${error.message}`);
    }
    const batch = (data ?? []) as unknown as Record<string, unknown>[];
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
}

const int = (value: unknown): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

export async function fetchEcfLpAccessCv(): Promise<EcfLpRow[]> {
  const [fresh, legacy] = await Promise.all([
    pageAll("ecf_lp_access_cv", "ad_url,ad_date,ad_url_group_name,access_count,cv_order,cv_payment"),
    pageAll("ecf_ad_access_cv", "ad_url,ad_date,access_count,cv_count"),
  ]);

  const merged = new Map<string, EcfLpRow>();
  // 先に履歴を入れ、あとから新しい方で上書きする
  for (const row of legacy) {
    const adUrl = String(row.ad_url ?? "");
    const adDate = String(row.ad_date ?? "");
    if (!adUrl || !adDate) continue;
    merged.set(`${adUrl}|${adDate}`, {
      adUrl, adDate, adUrlGroupName: null,
      accessCount: int(row.access_count), cvOrder: int(row.cv_count),
      cvPayment: null, source: "legacy",
    });
  }
  for (const row of fresh) {
    const adUrl = String(row.ad_url ?? "");
    const adDate = String(row.ad_date ?? "");
    if (!adUrl || !adDate) continue;
    merged.set(`${adUrl}|${adDate}`, {
      adUrl, adDate,
      adUrlGroupName: (row.ad_url_group_name as string | null) ?? null,
      accessCount: int(row.access_count), cvOrder: int(row.cv_order),
      cvPayment: row.cv_payment === null || row.cv_payment === undefined ? null : int(row.cv_payment),
      source: "lp",
    });
  }

  const rows = [...merged.values()].sort((left, right) =>
    left.adDate.localeCompare(right.adDate) || left.adUrl.localeCompare(right.adUrl));
  logger.info(
    { total: rows.length, fresh: fresh.length, legacy: legacy.length },
    "Fetched ECforce LP access/cv (merged)");
  return rows;
}
