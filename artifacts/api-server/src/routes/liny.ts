import { Router, type IRouter } from "express";
import {
  GetLinyScenarioFlowQueryParams,
  GetLinyScenarioFlowResponse,
  GetLinyDiagnosisSummaryResponse,
  GetLinyCvCohortsQueryParams,
  GetLinyCvCohortsResponse,
} from "@workspace/api-zod";
import { loadLinyFlowSources, loadLinyDiagnosisSummary, loadLinyCvCohortSources } from "../lib/liny-supabase.js";
import {
  flowMetrics,
  routeDays,
  routeSummaries,
  routeTotals,
  deriveIdentifiers,
  unknownScenarioNames,
  isIsoDate,
  effectiveAsOfForRange,
} from "../lib/liny-scenario-flow.js";
import { blockCohorts } from "../lib/liny-tag-cv.js";
import { buildCvCohorts, CV_COHORT_WINDOWS } from "../lib/liny-cv-cohorts.js";
import { logger } from "../lib/logger.js";

const router: IRouter = Router();

router.get("/liny/diagnosis-summary", async (req, res): Promise<void> => {
  try {
    res.json(GetLinyDiagnosisSummaryResponse.parse(await loadLinyDiagnosisSummary()));
  } catch (error) {
    req.log.error({ error }, "liny diagnosis summary failed");
    res.status(503).json({ error: "診断回答の集計を取得できませんでした" });
  }
});

router.get("/liny/cv-cohorts", async (req, res): Promise<void> => {
  const parsed = GetLinyCvCohortsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "コホート集計の条件が不正です" });
    return;
  }
  const grain = parsed.data.grain ?? "day";
  const dateFrom = parsed.data.dateFrom?.trim() || undefined;
  const dateTo = parsed.data.dateTo?.trim() || undefined;
  if ((dateFrom && !isIsoDate(dateFrom)) || (dateTo && !isIsoDate(dateTo))) {
    res.status(400).json({ error: "日付は YYYY-MM-DD 形式で指定してください" });
    return;
  }
  if (dateFrom && dateTo && dateFrom > dateTo) {
    res.status(400).json({ error: "期間の開始日が終了日より後です" });
    return;
  }

  try {
    const sources = await loadLinyCvCohortSources({ dateFrom, dateTo });
    const asOf = new Date().toISOString();
    const { rows, summary } = buildCvCohorts(sources.friends, sources.events, sources.cvTag.tagId, {
      grain,
      windows: CV_COHORT_WINDOWS,
      asOf,
    });
    res.json(GetLinyCvCohortsResponse.parse({
      grain,
      cvTag: sources.cvTag,
      summary,
      rows,
      asOf,
    }));
  } catch (error) {
    req.log.error({ error }, "liny cv cohorts failed");
    res.status(503).json({ error: error instanceof Error ? error.message : "コホート集計を取得できませんでした" });
  }
});

/**
 * 工程 → ECforceの識別子は `line_url_master`（配信URLのマスタ）から自動で引く。
 * **ハードコードしない。** シートにURLが足されたら次の同期から勝手に増える。
 */

/** コホート表で見る窓。当日＝即ブロック、7日＝初期離脱、30日＝定着の目安。 */
const BLOCK_WINDOWS = [1, 7, 30] as const;

const NOTES = [
  "**配信数は理論値です。** シナリオ開始から各Dayが経過した人のうち、**その日が来る前にシナリオを停止した人とブロックした人を外して**数えています。LINY APIに配信実績のエンドポイントが無く、ステップ配信はトーク履歴のsystemログにもテンプレ名が残らないため、実際に何通出たかは取得できません。",
  "「離脱済み」は、その工程の日が来る前にシナリオ停止（systemログの `stopped`）かブロックで抜けた人数です。停止は配信側の都合（CV後の停止など）でも起きるため、解除とは限りません。",
  "LPアクセス数とCV数（受注ベース）は実測です。スプレッドシート（GAS_IR_RAW_ECF）由来のECforce LPデータ（全期間）を、配信URLマスタと同じ識別子で突き合わせています。ECforce側には人単位の集計が無いため、アクセス人数は「—」になります。",
  "**開封数は取得できません。** LINEが提供していないため、ツールを変えても出せません。",
  "配信URLは経路ごとに別のものが発行されています（識別子の `_v3_` / `_new_`）。メッセージパック名は3経路とも同じなので、シートの**「経路名」列**で割り当てています。経路名が対応表に無い行は、どの工程にも入れず「未割り当て」に出します。",
  "経路はLINYのシナリオ名で分けています。2026-12-05に旧QR・新QR/アマギフの名前が変わっており、systemログはイベントが起きた時点の名前で残るため、リネーム前の名前（「SICKS提案用」「SICKS提案用（アマギフ経由）」）も同じ経路に寄せています。",
  "リッチメニューのURLは工程の配信ではないため、フロー図には入れず下に別枠で出しています。",
  "分岐のある工程（Day0・2・7・20）の分母は**診断に回答した人だけ**です。シナリオを開始しても診断に答えていない人はどの分岐にも入らないため、工程の人数を足しても開始人数には届きません。経路ごとに開始人数と回答人数を併記しています。",
  "工程のブロックは「その工程の配信が原因」ではありません。**その工程まで来て、次の工程の前に離脱した人数**です。窓はシナリオ開始からの経過日数で切っています（最後の工程は以降すべて）。",
  "コホート表の分母は窓ごとに変わります。追加から7日しか経っていない人を30日窓に入れると、ブロックする時間が無い人で薄まって「最近は良い」という嘘が出るためです。満了していない窓は率を出しません。",
  "即ブロック（追加と同時刻のブロック）は当日に数えています。差がわずかにマイナスへ振れるため、捨てると当日が過少になります。",
  "「未計測」の工程は0件ではありません。LINYに計測URLとして登録されていないURLは、アクセスされてもログに残らないためです。登録すればその日から数字が入ります。",
  "CVRは2種類あります。「CV / アクセス」はLPの決定率、「CV / 配信数」は配信全体の効率です。どちらを見るかで評価が変わります。",
  "「残り」は、まだそのDayに到達していない人数です。0でない工程の数字はこれから増えます。",
  "シナリオ別サマリーの**配信数は延べ通数**です。1人が複数の工程を受け取るため、流入数より大きくなります。分岐のある工程は診断に回答した人しか入らないので、流入数×工程数にもなりません。",
];

router.get("/liny/scenario-flow", async (req, res): Promise<void> => {
  const parsed = GetLinyScenarioFlowQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "集計期間の指定が不正です" });
    return;
  }
  const dateFrom = parsed.data.dateFrom?.trim() || undefined;
  const dateTo = parsed.data.dateTo?.trim() || undefined;
  if ((dateFrom && !isIsoDate(dateFrom)) || (dateTo && !isIsoDate(dateTo))) {
    res.status(400).json({ error: "日付は YYYY-MM-DD 形式で指定してください" });
    return;
  }
  if (dateFrom && dateTo && dateFrom > dateTo) {
    res.status(400).json({ error: "期間の開始日が終了日より後です" });
    return;
  }

  try {
    const sources = await loadLinyFlowSources({ dateFrom, dateTo });
    const derived = deriveIdentifiers(sources.urlMaster);
    const asOf = effectiveAsOfForRange(new Date().toISOString(), dateTo);
    const nodes = flowMetrics({
      starts: sources.starts,
      stops: sources.stops,
      choices: sources.choices,
      accesses: sources.accesses,
      clicksByIdentifier: sources.clicksByIdentifier,
      cvByIdentifier: sources.cvByIdentifier,
      identifiers: derived.byNode,
      blocks: sources.blocks,
      asOf,
    });
    const totalsByRoute = new Map(routeTotals(nodes).map((t) => [t.route, t]));
    const notes = [...NOTES];
    const unknown = unknownScenarioNames(sources.scenarioCounts.map((s) => s.name));
    if (unknown.length) {
      notes.push(`**経路に振り分けられないシナリオがあります：${unknown.join("・")}。** 集計から外れています。LINY側でシナリオを追加・改名した可能性があります。`);
    }
    const payload = {
      nodes: nodes.map((node) => ({ ...node, choice: node.choice ?? null })),
      v3Days: routeDays("v3"),
      oldqrDays: routeDays("oldqr"),
      newqrDays: routeDays("newqr"),
      routeSummaries: routeSummaries(sources.starts, sources.choices).map((summary) => {
        const totals = totalsByRoute.get(summary.route);
        return { ...summary, ...totals, route: summary.route };
      }),
      blockCohorts: blockCohorts(sources.friends, sources.blocks,
        { grain: "week", windows: BLOCK_WINDOWS, asOf }),
      scenarioCounts: sources.scenarioCounts,
      richMenu: derived.richMenu,
      unmatchedIdentifiers: derived.unmatched,
      notes,
      asOf,
    };
    res.json(GetLinyScenarioFlowResponse.parse(payload));
  } catch (error) {
    logger.error({ error }, "liny scenario flow failed");
    res.status(503).json({ error: error instanceof Error ? error.message : "データを取得できませんでした" });
  }
});

export default router;
