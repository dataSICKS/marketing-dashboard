import { Router, type IRouter } from "express";
import {
  SyncLineResponse, GetLineDataQueryParams, GetLineDataResponse,
  GetLineDeliveriesQueryParams, GetLineDeliveriesResponse,
} from "@workspace/api-zod";
import { fetchLineSheet } from "../lib/line-sheets.js";
import { saveLineSnapshot, fetchLineFromSupabase } from "../lib/line-supabase.js";
import { LINE_ZONES, aggregateDeliveries, verifyLineRow } from "../lib/line-sheet-parse.js";
import { fetchEcfLpAccessCv } from "../lib/ecf-lp-supabase.js";
import { clearLinyFlowCache, loadTouchpointZoneSources, type TouchpointZoneSources } from "../lib/liny-supabase.js";
import {
  buildV3Zone, mergeV3Zone,
  V3_TOUCHPOINT_ID, V3_TOUCHPOINT_NAME, V3_ZONE_KEY, V3_ZONE_LABEL,
} from "../lib/line-v3-zone.js";
import { aggregateLineRows, summarizeLineZone, type LineGrain } from "../lib/line-aggregate.js";

const router: IRouter = Router();

const GRAINS: LineGrain[] = ["day", "week", "month"];

/** 画面に常時出す読み方の注意。数字の意味を取り違えると結論が変わるものだけに絞る。 */
const DATA_NOTES = [
  "友だち数は「残存(active)」＝人数(累計) − ブロック数(累計) です。人数(累計)はブロックした人も含むので、友だち数としては使えません。",
  "残高（人数・ブロック累計・残存・シナリオ分類数）は期間の**最終日の値**です。週・月で足していません。足すと友だち数が日数倍になります。",
  "新規・即ブロック・LPアクセス・CVは期間の合計です。率は合計してから割っています（日ごとの率の平均ではありません）。",
  "LPアクセスはパラメURLに到達した数（ECforceのaccess_count）です。友だち追加数でもメッセージ開封数でもありません。",
  "当日新規と即ブロック数は翌朝に確定します。最新日が空欄なのは未確定のためで、0ではありません。",
  "サブスク転換率の分母はその期間の新規です。同一コホートの転換率ではありません（CVには過去に友だち追加した人も含まれます）。",
  "タグ計は経路別の合計です。全体との差は、タグが付いていない人（プラス）と流入タグを2本持つ人の二重計上（マイナス）が混ざります。タグ網羅率は約半分です。",
  "リッチメニューは友だちの残高を持ちません（経路を特定できないため）。LPアクセスとCVだけです。",
  "「V3シール」はLINYの流入経路「新シールV3」の通過ログから出しています。シールのQRを読んだ**その日のうちに**友だち追加した人を数えています。流入経路は既存の友だちも何度でも通るため、通過者がそのまま新規ではありません。",
  "V3シールのLPアクセスとCVは出していません。配信URLにもECforceの広告コードにも経路が残らないため、この経路のぶんだけを切り出せないからです。0件という意味ではありません。",
  "経路の一覧から「他経路」を外しました。あれは全体CV −（タグ計CV＋リッチメニューCV）の**残差**で、特定の経路の実績ではありません。全体CVの検算には引き続き使っています。",
];

const DELIVERY_NOTES = [
  "配信別はパラメURLの識別子から集計しています。CVはECforce由来です。",
  "**配信通数・開封数・クリック数はこのデータに含まれていません。** 元シートにLiny側のメッセージ単位の数字が入っていないため、開封率やCTRは出せません。",
  "識別子ごとのLPアクセスも取得できていないため、配信別のCVRは出せません（分母がありません）。経路別のLPアクセスは経路の表にあります。",
  "1つのメッセージパックに、セグメント（サブスク経験×子ども有無）ごとの識別子が複数あります。「枝」はそのうちCVが立った識別子の数です。",
  "パラメURLの一覧に無い識別子でCVが立っていた場合は「未登録の識別子」として別に出します。合計を合わせるために捨てていません。",
  "ステップ配信番号は、列の値が使えないときはメッセージパック名の丸数字（①②③…）から拾っています。",
];

/** 残差の列。検算には要るが経路としては出さない。 */
const HIDDEN_ZONES = ["other"];

const ZONE_OPTIONS = [
  ...LINE_ZONES.filter((zone) => !HIDDEN_ZONES.includes(zone.key)).map((zone) => ({
    key: zone.key,
    label: zone.label,
    hasBalance: zone.kind !== "cvOnly",
    hasCv: zone.kind !== "base",
    hasScenario: zone.kind === "qr",
  })),
  { key: V3_ZONE_KEY, label: V3_ZONE_LABEL, hasBalance: true, hasCv: false, hasScenario: false },
];

const TTL_MS = 5 * 60 * 1000;
let cache: { value: Awaited<ReturnType<typeof fetchLineFromSupabase>>; expires: number } | null = null;
let inFlight: Promise<Awaited<ReturnType<typeof fetchLineFromSupabase>>> | null = null;

/** 読み込みが同時に走らないようにする。1回の取得で数千行を読むため。 */
async function loadLine(force = false) {
  if (!force && cache && cache.expires > Date.now()) return cache.value;
  if (inFlight) return inFlight;
  const request = fetchLineFromSupabase();
  inFlight = request;
  try {
    const value = await request;
    cache = { value, expires: Date.now() + TTL_MS };
    return value;
  } finally {
    inFlight = null;
  }
}

/** 流入経路の素材もキャッシュする。全友だちぶんのブロック履歴まで引くため。 */
let v3Cache: { value: TouchpointZoneSources; expires: number } | null = null;
let v3InFlight: Promise<TouchpointZoneSources> | null = null;

async function loadV3Sources() {
  if (v3Cache && v3Cache.expires > Date.now()) return v3Cache.value;
  if (v3InFlight) return v3InFlight;
  const request = loadTouchpointZoneSources(V3_TOUCHPOINT_ID);
  v3InFlight = request;
  try {
    const value = await request;
    v3Cache = { value, expires: Date.now() + TTL_MS };
    return value;
  } finally {
    v3InFlight = null;
  }
}

const splitList = (value: string | undefined): string[] =>
  value ? value.split("|").map((item) => item.trim()).filter(Boolean) : [];

const isDate = (value: string | undefined): boolean => !value || /^\d{4}-\d{2}-\d{2}$/.test(value);

router.post("/line/sync", async (req, res): Promise<void> => {
  try {
    const snapshot = await fetchLineSheet();
    const syncedAt = new Date().toISOString();
    const saved = await saveLineSnapshot(snapshot.daily, snapshot.master, snapshot.cv, syncedAt);
    cache = null;
    clearLinyFlowCache();
    res.json(SyncLineResponse.parse({
      dailyRows: snapshot.daily.length,
      zoneRows: saved.zoneRows,
      masterRows: saved.masterRows,
      cvRows: saved.cvRows,
      issues: snapshot.issues,
      masterSkipped: snapshot.masterSkipped,
      masterDuplicates: snapshot.masterDuplicates,
      cvIdentifiers: snapshot.cvIdentifiers,
      syncedAt,
      columnCountWarning: snapshot.columnCountWarning,
      tabs: snapshot.tabs,
    }));
  } catch (err) {
    req.log.error({ err }, "Failed to sync the LINE report sheet");
    const message = err instanceof Error ? err.message : "原因不明のエラー";
    res.status(503).json({ error: `LINE実績レポートの取り込みに失敗しました: ${message}` });
  }
});

router.get("/line/data", async (req, res): Promise<void> => {
  const parsed = GetLineDataQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "表示単位の指定が不正です" });
    return;
  }
  const query = req.query as Record<string, string | undefined>;
  if (!isDate(query.dateFrom) || !isDate(query.dateTo)) {
    res.status(400).json({ error: "期間はYYYY-MM-DDで指定してください" });
    return;
  }
  if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) {
    res.status(400).json({ error: "期間の開始が終了より後です" });
    return;
  }
  try {
    const grain = (GRAINS as string[]).includes(parsed.data.grain ?? "") ? (parsed.data.grain as LineGrain) : "day";
    const zones = splitList(query.zones);
    const { daily, syncedAt } = await loadLine();
    const filters = { dateFrom: query.dateFrom, dateTo: query.dateTo, zones };
    // 読み取りの検算はDBから戻した行に対しても回す（保存のときに崩れていないかを見るため）。
    // V3を混ぜる前に回す。検算式が「他経路」を使うため。
    const issues = daily.flatMap((row) => verifyLineRow(row));
    const notes = [...DATA_NOTES];

    let rows = mergeV3Zone(daily, [], HIDDEN_ZONES);
    try {
      const sources = await loadV3Sources();
      if (sources.name !== V3_TOUCHPOINT_NAME) {
        // 経路を作り直されるとIDが別物を指す。黙って違う数字を出さない。
        throw new Error(`流入経路ID ${V3_TOUCHPOINT_ID} の名前が「${sources.name ?? "（見つかりません）"}」です`);
      }
      const v3 = buildV3Zone(sources.passes, sources.friends, sources.blocks, daily.at(-1)?.date);
      rows = mergeV3Zone(daily, v3.rows, HIDDEN_ZONES);
      if (v3.blockDateUnknown > 0) {
        notes.push(`V3シールのブロック累計のうち${v3.blockDateUnknown}人はブロック日時が取れず、最終日に寄せています。`);
      }
    } catch (err) {
      req.log.warn({ err }, "V3 touchpoint zone unavailable");
      notes.push("**V3シールの数字を取得できませんでした。** ほかの経路は表示できています。");
    }
    const dates = rows.map((row) => row.date);

    res.json(GetLineDataResponse.parse({
      grain,
      zones: ZONE_OPTIONS,
      items: aggregateLineRows(rows, grain, filters),
      summary: summarizeLineZone(rows, zones.length === 1 ? zones[0] : "overall", filters),
      issues: issues.slice(0, 50),
      columnCountWarning: null,
      dateMin: dates[0] ?? null,
      dateMax: dates.at(-1) ?? null,
      lastSyncedAt: syncedAt,
      notes,
    }));
  } catch (err) {
    req.log.error({ err }, "Failed to fetch LINE zone data");
    res.status(503).json({ error: "LINEの経路別データを取得できませんでした。取り込みを実行してください。" });
  }
});

router.get("/line/deliveries", async (req, res): Promise<void> => {
  const parsed = GetLineDeliveriesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "期間の指定が不正です" });
    return;
  }
  const query = req.query as Record<string, string | undefined>;
  if (!isDate(query.dateFrom) || !isDate(query.dateTo)) {
    res.status(400).json({ error: "期間はYYYY-MM-DDで指定してください" });
    return;
  }
  try {
    const { master, cv, syncedAt } = await loadLine();
    // ECforceのLPアクセスを重ねて、配信別のCVRを出せるようにする。
    // 取得に失敗しても配信別のCV自体は出せるので、落とさず空で続ける。
    let access: { adUrl: string; adDate: string; accessCount: number }[] = [];
    try {
      access = (await fetchEcfLpAccessCv()).map((row) => ({
        adUrl: row.adUrl, adDate: row.adDate, accessCount: row.accessCount,
      }));
    } catch (err) {
      req.log.warn({ err }, "ECforce LP access unavailable; delivery CVR will be omitted");
    }
    const result = aggregateDeliveries(master, cv, { dateFrom: query.dateFrom, dateTo: query.dateTo }, access);
    const dates = cv.map((row) => row.date).sort();
    const unmatchedCv = result.unmatched.reduce((total, item) => total + item.cv, 0);
    res.json(GetLineDeliveriesResponse.parse({
      items: result.items,
      unmatched: result.unmatched,
      bySubscription: result.bySubscription,
      byChild: result.byChild,
      byRoute: result.byRoute,
      totalCv: result.totalCv,
      matchedCv: result.totalCv - unmatchedCv,
      identifierCount: master.length,
      dateMin: dates[0] ?? null,
      dateMax: dates.at(-1) ?? null,
      lastSyncedAt: syncedAt,
      notes: DELIVERY_NOTES,
    }));
  } catch (err) {
    req.log.error({ err }, "Failed to fetch LINE deliveries");
    res.status(503).json({ error: "配信別のデータを取得できませんでした。取り込みを実行してください。" });
  }
});

export default router;
