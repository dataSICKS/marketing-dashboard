/**
 * 診断シナリオのフロー図と、工程ごとの 配信数 / クリック数 / CV数 / CVR。
 *
 * 図の構造は Figma のフロー図（board flpzQZCqmw4KHHouwQp9J2）を2026-12-01に読んで写したもの。
 * シナリオは2本で、LINYの systemログに出てくる名前と一致する。
 *   - `SICKS提案用`             … 通常経路。Day2/7/20 に診断回答による4分岐がある
 *   - `SICKS提案用（アマギフ経由）` … アマギフQR経由。分岐なし・Day2/7/20 は配信しない
 *
 * **数字の出どころと確度が工程ごとに違う。画面に必ず出すこと。**
 *   - 配信数   … ⚠️ **理論値**。シナリオ開始からN日が経過した人を数える。
 *                LINY APIに配信実績のエンドポイントが無く、ステップ配信は systemログにも
 *                テンプレ名が出ないため、実測できない。
 *   - クリック数 … 実測。LINYの計測URLアクセス（人単位・時刻つき）
 *   - CV数     … 実測。ECforce側の識別子別CV（`line_url_cv`）
 *   - 開封数   … **取得不能**。LINEが提供していない。
 *
 * 実行時importを持たない（型のみ）ので単体で試験できる。
 */
import type { ShindanBranch } from "./liny-scenario.ts";

export const SCENARIO_NORMAL = "SICKS提案用";
export const SCENARIO_AMAGIFT = "SICKS提案用（アマギフ経由）";

export type FlowRoute = "normal" | "amagift";

export interface FlowNode {
  id: string;
  day: number;
  route: FlowRoute;
  /** `all` は全員向け。q1/q2/q3 は診断の回答による分岐 */
  branch: Extract<ShindanBranch, "all" | "q1" | "q2" | "q3">;
  /** 分岐のときだけ。LINYのタグ名の「診断Q1：」以降と一致させる */
  choice?: string;
  label: string;
  /** 図の列。分岐は0〜3、全員向けは中央 */
  column: number;
}

/** 分岐の選択肢。LINYのタグ名（`診断Q1：磨き残し対策` の「：」以降）と同じ並び。 */
export const BRANCH_CHOICES: Readonly<Record<"q1" | "q2" | "q3", readonly string[]>> = {
  q1: ["磨き残し対策", "力を入れすぎない歯磨き", "ラクに続ける歯磨き", "歯ブラシ交換習慣"],
  q2: ["力を入れて磨いてしまう", "ちゃんと磨けているか不安", "時間をかけない", "意識したことがない"],
  q3: ["1ヶ月", "2〜3ヶ月", "毛先が開いて", "覚えてない"],
} as const;

/** Day0の診断結果タイプ。Q1の回答で決まる（配信ログの「0日目 - 診断結果（A：磨き残しタイプ）」と対応）。 */
export const RESULT_TYPES: readonly string[] = ["A：磨き残しタイプ", "B：歯ぐきケアタイプ", "C：ラクしたいタイプ", "D：しっかり派タイプ"];

interface StepSpec {
  day: number;
  branch: FlowNode["branch"];
  label: string;
  /** アマギフ経路にも同じ工程があるか */
  amagift: boolean;
}

/** 通常経路の工程。Figmaのフロー図の通り。 */
const STEPS: readonly StepSpec[] = [
  { day: 0, branch: "q1", label: "診断結果", amagift: false },
  { day: 2, branch: "q1", label: "悩みに答える", amagift: false },
  { day: 4, branch: "all", label: "選ばれる理由", amagift: true },
  { day: 7, branch: "q2", label: "磨き方に答える", amagift: false },
  { day: 11, branch: "all", label: "定期便紹介", amagift: true },
  { day: 15, branch: "all", label: "定期便FAQ", amagift: true },
  { day: 18, branch: "all", label: "定期訴求", amagift: true },
  { day: 20, branch: "q3", label: "交換頻度に答える", amagift: false },
  { day: 22, branch: "all", label: "定期訴求", amagift: true },
  { day: 24, branch: "all", label: "UGC＆定期訴求", amagift: true },
  { day: 25, branch: "all", label: "定期引き上げラスト", amagift: true },
] as const;

/** アマギフ経路のDay0だけ内容が違う（あいさつ＋アマギフ受取。診断に入らない）。 */
const AMAGIFT_DAY0: StepSpec = { day: 0, branch: "all", label: "あいさつ・アマギフ受取", amagift: true };

function buildNodes(): FlowNode[] {
  const nodes: FlowNode[] = [];
  for (const step of STEPS) {
    if (step.branch === "all") {
      nodes.push({ id: `normal-d${step.day}`, day: step.day, route: "normal", branch: "all", label: step.label, column: 1.5 });
      continue;
    }
    const choices = BRANCH_CHOICES[step.branch];
    choices.forEach((choice, index) => {
      nodes.push({
        id: `normal-d${step.day}-${step.branch}-${index + 1}`,
        day: step.day,
        route: "normal",
        branch: step.branch,
        choice,
        // Day0は診断結果タイプの名前で見せる。分岐の根拠はQ1で同じ。
        label: step.day === 0 ? RESULT_TYPES[index] : `${step.label}（${choice}）`,
        column: index,
      });
    });
  }
  nodes.push({ ...AMAGIFT_DAY0, id: "amagift-d0", route: "amagift", column: 1.5 });
  for (const step of STEPS) {
    if (!step.amagift) continue;
    nodes.push({ id: `amagift-d${step.day}`, day: step.day, route: "amagift", branch: "all", label: step.label, column: 1.5 });
  }
  return nodes;
}

export const FLOW_NODES: readonly FlowNode[] = buildNodes();

/** 経路ごとの工程の並び（Dayの昇順）。図の縦の繋がり。 */
export function routeDays(route: FlowRoute): number[] {
  return [...new Set(FLOW_NODES.filter((n) => n.route === route).map((n) => n.day))].sort((a, b) => a - b);
}

export interface ScenarioStart {
  friendId: number;
  scenarioName: string;
  /** シナリオ開始日時（ISO8601） */
  startedAt: string;
}

export interface UrlAccess {
  friendId: number;
  identifier: string | null;
  accessedAt: string;
}

/** 友だちが持つ診断の選択肢。`診断Q1：磨き残し対策` の「：」以降を入れる。 */
export interface FriendChoices {
  friendId: number;
  q1?: string;
  q2?: string;
  q3?: string;
}

/** 工程 → ECforceの識別子。LINYに計測URLを登録したら埋める。空なら「未計測」。 */
export type IdentifierMap = Readonly<Record<string, readonly string[]>>;

export interface FlowNodeMetrics extends FlowNode {
  /** ⚠️ 理論値。シナリオ開始からday日が経過し、分岐条件にも合う人数 */
  reached: number;
  /** 到達者のうち、まだday日が経っていない人がいるか（いるなら数字はまだ伸びる） */
  pending: number;
  clicks: number;
  clickFriends: number;
  cv: number;
  /** clicks / reached */
  clickRate: number | null;
  /** cv / clicks */
  cvr: number | null;
  /** cv / reached */
  cvrOnReach: number | null;
  identifiers: readonly string[];
  /** 識別子が割り当てられているか。false なら クリック・CVは測れていない（0ではない） */
  measured: boolean;
}

const DAY_MS = 86400000;

/**
 * 工程ごとの数字を出す。
 *
 * **`measured: false` の工程は「0件」ではなく「測れていない」。** 画面で区別すること。
 * 計測URLとして登録されていないURLはLINYのログに出ないため、クリックが実際にあっても0になる。
 */
export function flowMetrics(options: {
  starts: readonly ScenarioStart[];
  choices: readonly FriendChoices[];
  accesses: readonly UrlAccess[];
  /** 識別子ごとのCV数（ECforce側） */
  cvByIdentifier: Readonly<Record<string, number>>;
  identifiers: IdentifierMap;
  asOf: string;
}): FlowNodeMetrics[] {
  const { starts, choices, accesses, cvByIdentifier, identifiers, asOf } = options;
  const limit = Date.parse(asOf);
  const choiceOf = new Map(choices.map((c) => [c.friendId, c]));

  // シナリオ開始は1人1回にする（同じシナリオに入り直した場合は最初を使う）
  const firstStart = new Map<string, number>();
  for (const start of starts) {
    const key = `${start.friendId}:${start.scenarioName}`;
    const at = Date.parse(start.startedAt);
    if (Number.isNaN(at)) continue;
    const held = firstStart.get(key);
    if (held === undefined || at < held) firstStart.set(key, at);
  }
  const byRoute: Record<FlowRoute, { friendId: number; startedAt: number }[]> = { normal: [], amagift: [] };
  for (const [key, at] of firstStart) {
    const [friendId, name] = [Number(key.split(":")[0]), key.slice(key.indexOf(":") + 1)];
    if (name === SCENARIO_NORMAL) byRoute.normal.push({ friendId, startedAt: at });
    else if (name === SCENARIO_AMAGIFT) byRoute.amagift.push({ friendId, startedAt: at });
  }

  const clicksBy = new Map<string, { count: number; friends: Set<number> }>();
  for (const access of accesses) {
    if (!access.identifier) continue;
    const held = clicksBy.get(access.identifier) ?? { count: 0, friends: new Set<number>() };
    held.count += 1;
    held.friends.add(access.friendId);
    clicksBy.set(access.identifier, held);
  }

  return FLOW_NODES.map((node) => {
    const members = byRoute[node.route];
    let reached = 0;
    let pending = 0;
    for (const member of members) {
      if (node.choice) {
        const held = choiceOf.get(member.friendId);
        const answer = held?.[node.branch as "q1" | "q2" | "q3"];
        if (answer !== node.choice) continue;
      }
      if (member.startedAt + node.day * DAY_MS <= limit) reached += 1;
      else pending += 1;
    }
    const ids = identifiers[node.id] ?? [];
    let clicks = 0;
    const friends = new Set<number>();
    let cv = 0;
    for (const id of ids) {
      const held = clicksBy.get(id);
      if (held) {
        clicks += held.count;
        for (const f of held.friends) friends.add(f);
      }
      cv += cvByIdentifier[id] ?? 0;
    }
    return {
      ...node,
      reached,
      pending,
      clicks,
      clickFriends: friends.size,
      cv,
      clickRate: reached ? clicks / reached : null,
      cvr: clicks ? cv / clicks : null,
      cvrOnReach: reached ? cv / reached : null,
      identifiers: ids,
      measured: ids.length > 0,
    };
  });
}
