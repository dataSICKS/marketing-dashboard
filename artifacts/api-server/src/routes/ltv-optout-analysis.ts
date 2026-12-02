import { Router, type Request, type IRouter } from "express";
import {
  GetLtvOptoutAnalysisQueryParams, GetLtvOptoutAnalysisResponse, RefreshLtvOptoutAnalysisResponse,
  GetOptoutMailAnalysisQueryParams, GetOptoutMailAnalysisResponse,
  GetSameDayStepDeliveriesQueryParams, GetSameDayStepDeliveriesResponse,
} from "@workspace/api-zod";
import type { LtvRow } from "../lib/ltv-types.js";
import { analyzeOptoutTiming, normalizeAnalysisDate } from "../lib/ltv-optout-analysis.js";
import { analyzeOptoutMail, coverageAgainstAggregate } from "../lib/optout-mail-analysis.js";
import { summarizeScenarios, scenarioKinds, filterByKind, blastResponses, type ScenarioKind } from "../lib/ma-scenario-kind.js";
import { loadOptoutAnalysisSources } from "../lib/ltv-optout-sources.js";
import { fetchRowsFromSupabase } from "../lib/newsletter-supabase.js";
import { getCache } from "../lib/newsletter-cache.js";
import { normalizeNewsletterDate } from "../lib/newsletter-date.js";
import { logger } from "../lib/logger.js";
import { AnalysisResultCache } from "../lib/analysis-result-cache.js";
import { analyzeSameDayStepDeliveries } from "../lib/same-day-step-deliveries.js";
import { analyzeStepDeliveryOutcomes } from "../lib/step-delivery-outcomes.js";

/**
 * オプトアウトのデータが始まる日。元のBigQueryクエリが `imported_date >= 2026-01-01` 起点で、
 * そこから1日引いた日付を出しているため、取得できる最も古い解除日はこの日になる。
 * これより前から配信が始まっている顧客は「解除したのに記録に出てこない」可能性が残る。
 */
const OPTOUT_DATA_FROM = "2025-12-31";

/**
 * 配信への反応ではないと分かっているオプトアウト日。
 *
 * 2026-04-01 に485件、04-08 に892件、04-09 に1,289件。平常日は中央値10件で、
 * これらの日の配信はそれぞれ255通・182通・165通しかない。**配信数の5〜8倍の解除**は
 * 配信への反応では起こり得ないため、名簿の一括処理と判断して外す。
 * 3日で2,666件＝全オプトアウトの31%にあたり、残すと集計が歪む。
 * （何の処理だったかは未確認。分かれば `05_Decisions` に残す）
 */
const BULK_OPTOUT_DATES = ["2026-04-01", "2026-04-08", "2026-04-09"] as const;

/** 集計側の配信日は `2026/11/04` 形式やシートの連番。比較のためISOに寄せる。 */
const toIsoDate = (value: string): string | null => {
  try {
    return normalizeNewsletterDate(value).replaceAll("/", "-");
  } catch {
    return null;
  }
};

/**
 * 個票の網羅率を出すための集計行。取れなくても分析自体は続ける
 * （網羅率が「不明」になるだけで、ハザードの計算には使っていない）。
 */
async function loadAggregateRows() {
  const cached = getCache();
  if (cached) return cached.rows;
  const { rows } = await fetchRowsFromSupabase();
  return rows;
}

type LoadPurchases = (req: Request) => Promise<{ rows: LtvRow[]; syncedAt: string | null }>;

/** Inject the normal ALL-channel LTV source, sharing its DB cache and single-flight reads. */
export function createLtvOptoutRouter(loadPurchases: LoadPurchases): IRouter {
  const router: IRouter = Router();
  const timingResults = new AnalysisResultCache<ReturnType<typeof GetLtvOptoutAnalysisResponse.parse>>();
  const mailResults = new AnalysisResultCache<ReturnType<typeof GetOptoutMailAnalysisResponse.parse>>();
  const sameDayResults = new AnalysisResultCache<ReturnType<typeof GetSameDayStepDeliveriesResponse.parse>>();
  router.get("/ltv/same-day-step-deliveries", async (req, res): Promise<void> => {
    // Generated numeric-enum query schemas do not coerce wire-format strings.
    // Leave arrays/objects untouched so malformed repeated parameters still fail.
    const parsed = GetSameDayStepDeliveriesQueryParams.safeParse({
      ...req.query,
      followupDays: typeof req.query.followupDays === "string" ? Number(req.query.followupDays) : req.query.followupDays,
    });
    const validDate = (value?: string) => value === undefined ||
      /^\d{4}-\d{2}-\d{2}$/.test(value) && normalizeAnalysisDate(value) !== null;
    if (!parsed.success || !validDate(parsed.data.from) || !validDate(parsed.data.to) ||
      (parsed.data.from && parsed.data.to && parsed.data.from > parsed.data.to)) {
      res.status(400).json({ error: "配信日はYYYY-MM-DDの有効な日付を、開始から終了の順に指定してください。" });
      return;
    }
    try {
      const snapshot = await loadOptoutAnalysisSources();
      if (!snapshot.deliveries.available) throw new Error("配信履歴を取得できませんでした");
      const key = JSON.stringify(parsed.data);
      const cached = sameDayResults.get(key, [snapshot]);
      if (cached) { res.json(cached); return; }
      const events = snapshot.deliveries.events;
      const steps = filterByKind(events, scenarioKinds(summarizeScenarios(events)), "step");
      const latestOptout = snapshot.optouts.map((row) => row.optoutDate).filter((date) => normalizeAnalysisDate(date) === date).sort().at(-1);
      // Conservative bounds from known recorded dates, not an assertion that CSVs
      // cover every date/scenario. Do not fabricate mature retention after the last record.
      const observationTo = latestOptout && snapshot.deliveries.to
        ? [latestOptout, snapshot.deliveries.to, normalizeAnalysisDate(snapshot.fetchedAt)!].sort()[0] : null;
      const result = GetSameDayStepDeliveriesResponse.parse(
        {
          ...analyzeSameDayStepDeliveries(steps, parsed.data, snapshot.fetchedAt),
          outcomes: analyzeStepDeliveryOutcomes(steps, snapshot.optouts, {
            ...parsed.data, observationFrom: OPTOUT_DATA_FROM, observationTo,
          }),
        },
      );
      sameDayResults.set(key, [snapshot], result);
      res.json(result);
    } catch (err) {
      req.log.error({ err }, "Failed to aggregate same-day step deliveries");
      res.status(503).json({ error: "配信履歴を取得できませんでした。時間をおいて再読み込みしてください。" });
    }
  });
  router.get("/ltv/optout-analysis", async (req, res): Promise<void> => {
    const parsed = GetLtvOptoutAnalysisQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "検索条件またはページの指定が不正です" });
      return;
    }
    const filters = parsed.data;
    const validMonth = (value?: string) => !value || /^\d{4}-\d{2}$/.test(value) && normalizeAnalysisDate(`${value}-01`) !== null;
    const validDate = (value?: string) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value) && normalizeAnalysisDate(value) !== null;
    if (!validMonth(filters.monthFrom) || !validMonth(filters.monthTo) ||
      !validDate(filters.optoutFrom) || !validDate(filters.optoutTo) ||
      (filters.monthFrom && filters.monthTo && filters.monthFrom > filters.monthTo) ||
      (filters.optoutFrom && filters.optoutTo && filters.optoutFrom > filters.optoutTo)) {
      res.status(400).json({ error: "初回購入月はYYYY-MM、解除日はYYYY-MM-DDの有効な日付を、開始から終了の順に指定してください" });
      return;
    }
    try {
      const [purchases, snapshot] = await Promise.all([loadPurchases(req), loadOptoutAnalysisSources()]);
      const key = JSON.stringify(filters);
      const sources = [purchases.rows, snapshot];
      const cached = timingResults.get(key, sources);
      if (cached) { res.json(cached); return; }
      const analysis = analyzeOptoutTiming(purchases.rows, snapshot.optouts, snapshot.mail, filters, {
        purchaseSyncedAt: purchases.syncedAt, fetchedAt: snapshot.fetchedAt,
      });
      const result = GetLtvOptoutAnalysisResponse.parse(analysis);
      timingResults.set(key, sources, result);
      res.json(result);
    } catch (err) {
      req.log.error({ err }, "Failed to analyze customer opt-out timing");
      res.status(503).json({ error: "購入データまたは解除履歴を取得できませんでした。時間をおいて再取得してください。" });
    }
  });
  router.get("/ltv/optout-mail-analysis", async (req, res): Promise<void> => {
    const parsed = GetOptoutMailAnalysisQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "表示件数の下限の指定が不正です" });
      return;
    }
    try {
      const [purchases, snapshot] = await Promise.all([
        loadPurchases(req),
        loadOptoutAnalysisSources(),
      ]);
      const picked = new Set(
        String((req.query as Record<string, string | undefined>).scenarios ?? "")
          .split("|").map((name) => name.trim()).filter(Boolean),
      );
      const key = JSON.stringify([parsed.data, [...picked].sort(), new Date().toISOString().slice(0, 10)]);
      const sources = [purchases.rows, snapshot];
      const cached = mailResults.get(key, sources);
      if (cached) { res.json(cached); return; }
      const aggregate = await loadAggregateRows().catch((err: unknown) => {
        logger.warn({ err }, "Aggregate rows unavailable; coverage will be unknown");
        return [];
      });
      const coverage = aggregate.length
        ? coverageAgainstAggregate(snapshot.deliveries, aggregate, toIsoDate)
        : undefined;

      // 種別の判定は配信履歴**全体**から出す。絞り込んだあとで判定すると期間が縮んで
      // ステップ配信まで一斉配信に見えてしまう。
      const scenarios = summarizeScenarios(snapshot.deliveries.events);
      const kinds = scenarioKinds(scenarios);
      const kind = (parsed.data.scenarioKind ?? "step") as ScenarioKind | "all";
      let events = kind === "all" ? snapshot.deliveries.events : filterByKind(snapshot.deliveries.events, kinds, kind);
      if (picked.size) events = events.filter((event) => picked.has(event.scenarioName));
      const dates = events.map((event) => event.date).sort();

      const analysis = analyzeOptoutMail(
        { ...snapshot.deliveries, events, from: dates[0] ?? null, to: dates.at(-1) ?? null },
        snapshot.optouts, purchases.rows,
        {
          minEvents: parsed.data.minEvents,
          optoutDataFrom: OPTOUT_DATA_FROM,
          excludeOptoutDates: BULK_OPTOUT_DATES,
          scenarioKind: kind,
        },
        {
          purchaseSyncedAt: purchases.syncedAt, fetchedAt: snapshot.fetchedAt, coverage,
          scenarios,
          blasts: blastResponses(scenarios, snapshot.optouts, { excludeDates: BULK_OPTOUT_DATES }),
        },
      );
      const result = GetOptoutMailAnalysisResponse.parse(analysis);
      // Retry unavailable coverage on the next request rather than caching a degraded result.
      if (aggregate.length) mailResults.set(key, sources, result);
      res.json(result);
    } catch (err) {
      req.log.error({ err }, "Failed to analyze deliveries against opt-out");
      res.status(503).json({ error: "配信履歴または解除履歴を取得できませんでした。時間をおいて再取得してください。" });
    }
  });
  router.post("/ltv/optout-analysis/refresh", async (req, res): Promise<void> => {
    try {
      const snapshot = await loadOptoutAnalysisSources(true);
      timingResults.clear();
      mailResults.clear();
      sameDayResults.clear();
      res.json(RefreshLtvOptoutAnalysisResponse.parse({ fetchedAt: snapshot.fetchedAt, mailAvailable: snapshot.mail.available }));
    } catch (err) {
      req.log.error({ err }, "Failed to refresh opt-out analysis snapshots");
      res.status(503).json({ error: "元シートからの再取得に失敗しました。時間をおいて再度お試しください。" });
    }
  });
  return router;
}
