import { Router, type IRouter } from "express";
import { GetLinyScenarioFlowResponse } from "@workspace/api-zod";
import { loadLinyFlowSources } from "../lib/liny-supabase.js";
import { flowMetrics, routeDays, routeSummaries, deriveIdentifiers } from "../lib/liny-scenario-flow.js";
import { logger } from "../lib/logger.js";

const router: IRouter = Router();

/**
 * 工程 → ECforceの識別子は `line_url_master`（配信URLのマスタ）から自動で引く。
 * **ハードコードしない。** シートにURLが足されたら次の同期から勝手に増える。
 */

const NOTES = [
  "**配信数は理論値です。** シナリオ開始から各Dayが経過した人数を数えています。LINY APIに配信実績のエンドポイントが無く、ステップ配信はトーク履歴のsystemログにもテンプレ名が残らないため、実際に何通出たかは取得できません。",
  "クリック数とCV数は実測です。クリックはLINYの計測URLアクセス（人単位・時刻つき）、CVはECforce側の識別子別CVで、両者は同じ識別子で突き合わせています。",
  "**開封数は取得できません。** LINEが提供していないため、ツールを変えても出せません。",
  "全員向けの工程（Day4・11・15・18・22・24・25）は、通常経路とアマギフ経路で**同じ配信URL**を使っています。クリックとCVは2経路の合計で、経路別には割れません。",
  "リッチメニューのURLは工程の配信ではないため、フロー図には入れず下に別枠で出しています。",
  "分岐のある工程（Day0・2・7・20）の分母は**診断に回答した人だけ**です。シナリオを開始しても診断に答えていない人はどの分岐にも入らないため、工程の人数を足しても開始人数には届きません。経路ごとに開始人数と回答人数を併記しています。",
  "「未計測」の工程は0件ではありません。LINYに計測URLとして登録されていないURLは、クリックされてもログに残らないためです。登録すればその日から数字が入ります。",
  "CVRは2種類あります。「CV / クリック」はLPの決定率、「CV / 配信数」は配信全体の効率です。どちらを見るかで評価が変わります。",
  "「残り」は、まだそのDayに到達していない人数です。0でない工程の数字はこれから増えます。",
];

router.get("/liny/scenario-flow", async (_req, res): Promise<void> => {
  try {
    const sources = await loadLinyFlowSources();
    const derived = deriveIdentifiers(sources.urlMaster);
    const asOf = new Date().toISOString();
    const nodes = flowMetrics({
      starts: sources.starts,
      choices: sources.choices,
      accesses: sources.accesses,
      cvByIdentifier: sources.cvByIdentifier,
      identifiers: derived.byNode,
      asOf,
    });
    const payload = {
      nodes: nodes.map((node) => ({ ...node, choice: node.choice ?? null })),
      normalDays: routeDays("normal"),
      amagiftDays: routeDays("amagift"),
      routeSummaries: routeSummaries(sources.starts, sources.choices),
      scenarioCounts: sources.scenarioCounts,
      richMenu: derived.richMenu,
      unmatchedIdentifiers: derived.unmatched,
      notes: NOTES,
      asOf,
    };
    res.json(GetLinyScenarioFlowResponse.parse(payload));
  } catch (error) {
    logger.error({ error }, "liny scenario flow failed");
    res.status(503).json({ error: error instanceof Error ? error.message : "データを取得できませんでした" });
  }
});

export default router;
