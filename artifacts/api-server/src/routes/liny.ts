import { Router, type IRouter } from "express";
import { GetLinyScenarioFlowResponse } from "@workspace/api-zod";
import { loadLinyFlowSources } from "../lib/liny-supabase.js";
import { flowMetrics, routeDays, type IdentifierMap } from "../lib/liny-scenario-flow.js";
import { logger } from "../lib/logger.js";

const router: IRouter = Router();

/**
 * 工程 → ECforceの識別子（配信URLの `?u=` の値）。
 *
 * **まだ空。** LINYの管理画面で診断シナリオの各工程のLPリンクを「計測URL」として
 * 登録すると、アクセスが `liny_url_access` に入ってくる。識別子が分かった工程から
 * ここに足していく。
 *
 * 割り当てが無い工程は画面で「未計測」と出す。**0件ではない**ので混同しないこと
 * （計測URLとして登録していないURLは、実際にクリックされてもログに出ない）。
 *
 * 2026-12-01時点で診断回答者がアクセスした計測URLは
 * `kisekino_haburashi_LINE_F_all_q1` の4件だけで、どの工程のものか未確定のため入れていない。
 */
const NODE_IDENTIFIERS: IdentifierMap = {};

const NOTES = [
  "**配信数は理論値です。** シナリオ開始から各Dayが経過した人数を数えています。LINY APIに配信実績のエンドポイントが無く、ステップ配信はトーク履歴のsystemログにもテンプレ名が残らないため、実際に何通出たかは取得できません。",
  "クリック数とCV数は実測です。クリックはLINYの計測URLアクセス（人単位・時刻つき）、CVはECforce側の識別子別CVで、両者は同じ識別子で突き合わせています。",
  "**開封数は取得できません。** LINEが提供していないため、ツールを変えても出せません。",
  "「未計測」の工程は0件ではありません。LINYに計測URLとして登録されていないURLは、クリックされてもログに残らないためです。登録すればその日から数字が入ります。",
  "CVRは2種類あります。「CV / クリック」はLPの決定率、「CV / 配信数」は配信全体の効率です。どちらを見るかで評価が変わります。",
  "「残り」は、まだそのDayに到達していない人数です。0でない工程の数字はこれから増えます。",
];

router.get("/liny/scenario-flow", async (_req, res): Promise<void> => {
  try {
    const sources = await loadLinyFlowSources();
    const asOf = new Date().toISOString();
    const nodes = flowMetrics({
      starts: sources.starts,
      choices: sources.choices,
      accesses: sources.accesses,
      cvByIdentifier: sources.cvByIdentifier,
      identifiers: NODE_IDENTIFIERS,
      asOf,
    });
    const payload = {
      nodes: nodes.map((node) => ({ ...node, choice: node.choice ?? null })),
      normalDays: routeDays("normal"),
      amagiftDays: routeDays("amagift"),
      scenarioCounts: sources.scenarioCounts,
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
