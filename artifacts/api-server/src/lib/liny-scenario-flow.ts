/**
 * 診断シナリオのフロー図と、工程ごとの 配信数 / クリック数 / CV数 / CVR。
 *
 * 図の構造は Figma のフロー図（board flpzQZCqmw4KHHouwQp9J2）を2026-12-01に読んで写したもの。
 * Figma は2本立てで、経路3本のうち V3 と旧QR が同じ図を使う。
 *   - `v3` / `oldqr` … 診断回答による4分岐がある（Day0/2/7/20）。未回答者にはDay1の引き上げ
 *   - `newqr`        … アマギフ受取から始まる。分岐なし・Day1/2/7/20 は配信しない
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

export const SCENARIO_PREFIX = "SICKS提案用";

export const SCENARIO_V3 = "SICKS提案用（V3）";
export const SCENARIO_OLDQR = "SICKS提案用（旧QR）";
export const SCENARIO_NEWQR = "SICKS提案用（新QR/アマギフ）";
/** 2026-12-05にリネームされる前の名前。 */
export const SCENARIO_OLDQR_BEFORE_RENAME = "SICKS提案用";
export const SCENARIO_NEWQR_BEFORE_RENAME = "SICKS提案用（アマギフ経由）";

export type FlowRoute = "v3" | "oldqr" | "newqr";

/**
 * 2026-12-05に旧QR・新QRのシナリオ名を変えている。systemログはイベントが起きた時点の
 * 名前で残るので、1人の進行が新旧2つの名前にまたがる（11月に開始した人の完了ログは新名側）。
 * 旧名を同じ経路に寄せないと「開始したのに完了0」「開始していないのに完了が出る」になる。
 */
export const SCENARIO_ROUTES: Readonly<Record<string, FlowRoute>> = {
  [SCENARIO_V3]: "v3",
  [SCENARIO_OLDQR]: "oldqr",
  [SCENARIO_OLDQR_BEFORE_RENAME]: "oldqr",
  [SCENARIO_NEWQR]: "newqr",
  [SCENARIO_NEWQR_BEFORE_RENAME]: "newqr",
};

export const SCENARIO_NAMES: readonly string[] = Object.keys(SCENARIO_ROUTES);

export function classifyScenarioRoute(scenarioName: string): FlowRoute | null {
  return SCENARIO_ROUTES[scenarioName] ?? null;
}

/**
 * 対応表に無い「SICKS提案用〜」。またリネームされたときに黙って集計から消えるのを防ぐ。
 */
export function unknownScenarioNames(names: readonly string[]): string[] {
  return [...new Set(names.filter((n) => n.startsWith(SCENARIO_PREFIX) && !(n in SCENARIO_ROUTES)))].sort();
}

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
  /** 診断に答えなかった人だけへの引き上げ配信。branch は all だが母数は全員ではない。 */
  unanswered?: boolean;
}

/** 分岐の選択肢。LINYのタグ名（`診断Q1：磨き残し対策` の「：」以降）と同じ並び。 */
export const BRANCH_CHOICES: Readonly<Record<"q1" | "q2" | "q3", readonly string[]>> = {
  q1: ["磨き残し対策", "力を入れすぎない歯磨き", "ラクに続ける歯磨き", "歯ブラシ交換習慣"],
  q2: ["力を入れて磨いてしまう", "ちゃんと磨けているか不安", "時間をかけない", "意識したことがない"],
  q3: ["1ヶ月", "2〜3ヶ月", "毛先が開いて", "覚えてない"],
} as const;

/** Day0の診断結果タイプ。Q1の回答で決まる（配信ログの「0日目 - 診断結果（A：磨き残しタイプ）」と対応）。 */
export const RESULT_TYPES: readonly string[] = ["A：磨き残しタイプ", "B：歯ぐきケアタイプ", "C：ラクしたいタイプ", "D：しっかり派タイプ"];

/**
 * 配信URL名の `content` → 分岐の選択肢（LINYのタグ名）。
 * `liny-scenario.ts` の BRANCH_MAPPINGS と同じ対応を、引きやすい向きにしたもの。
 * Day0の診断結果も同じ content を使う（`0d_result_磨き残し対策_shindan`）。
 */
export const CONTENT_TO_CHOICE: Readonly<Record<"q1" | "q2" | "q3", Readonly<Record<string, string>>>> = {
  q1: {
    "磨き残し対策": "磨き残し対策",
    "歯茎ケア": "力を入れすぎない歯磨き",
    "ラクしたい": "ラクに続ける歯磨き",
    "しっかり派": "歯ブラシ交換習慣",
  },
  q2: {
    "力入りすぎ": "力を入れて磨いてしまう",
    "丁寧不安": "ちゃんと磨けているか不安",
    "ラクしたい": "時間をかけない",
    "特になし": "意識したことがない",
  },
  // ⚠️ q3は識別子の番号順と選択肢の並びが一致しない。番号ではなく content で引くこと。
  q3: {
    "毛先広がり": "毛先が開いて",
    "交換時期忘れ": "覚えてない",
    "同じ歯ブラシ": "2〜3ヶ月",
    "交換サイン": "1ヶ月",
  },
} as const;

/** 配信URLのマスタ1行。`line_url_master` から来る。 */
export interface UrlMasterRow {
  identifier: string;
  /** 例 `20d_q3_毛先広がり_shindan`。**経路をまたいで同じ名前が使われる。** */
  messagePack: string | null;
  /** シートの「経路名」。例 `V3` / `旧QR` / `新QR（アマギフ）` */
  route: string | null;
}

/**
 * シートの「経路名」→ 図の経路。
 * 診断シナリオのURLは経路ごとに別物が発行されているが、メッセージパック名は
 * 3経路とも同じなので、**パック名では割れない**。識別子の `_v3_` / `_new_` でも
 * 見分けられるが、命名の規則に頼らず経路名で引く。
 */
export const URL_ROUTE_NAMES: Readonly<Record<string, FlowRoute>> = {
  "V3": "v3",
  "旧QR": "oldqr",
  "新QR（アマギフ）": "newqr",
};

export interface DerivedIdentifiers {
  byNode: Record<string, string[]>;
  /** リッチメニューのURL。工程の配信ではないので別枠にする */
  richMenu: { day: number; identifier: string; route: FlowRoute }[];
  /** どの工程にも割り当てられなかった `_shindan` のURL */
  unmatched: string[];
}

const PACK = /^(\d+)d_(all|q1|q2|q3|result)_(.+)_shindan$/;

/**
 * 配信URLのマスタから、工程 → 識別子の対応を作る。
 *
 * **ハードコードしない。** シートにURLが足されたら自動で増える。
 * 経路はシートの「経路名」で決める。メッセージパック名は3経路とも同じものが使われていて、
 * パック名だけで割り当てると同じ識別子が3経路に入り、アクセスとCVが重複する。
 */
export function deriveIdentifiers(rows: readonly UrlMasterRow[]): DerivedIdentifiers {
  const byNode: Record<string, string[]> = {};
  const richMenu: DerivedIdentifiers["richMenu"] = [];
  const unmatched: string[] = [];
  const nodeIds = new Set(FLOW_NODES.map((n) => n.id));

  const push = (id: string, identifier: string) => {
    if (!nodeIds.has(id)) return false;
    (byNode[id] ??= []).push(identifier);
    return true;
  };

  for (const row of rows) {
    const match = PACK.exec((row.messagePack ?? "").trim());
    if (!match) continue;
    const route = URL_ROUTE_NAMES[(row.route ?? "").trim()];
    if (!route) {
      // 経路名が対応表に無い。増えたときに黙って消えないよう拾っておく
      unmatched.push(row.identifier);
      continue;
    }
    const day = Number(match[1]);
    const branch = match[2] as "all" | "q1" | "q2" | "q3" | "result";
    const content = match[3];

    if (content === "リッチメニュー") {
      richMenu.push({ day, identifier: row.identifier, route });
      continue;
    }
    if (branch === "all") {
      if (!push(`${route}-d${day}`, row.identifier)) unmatched.push(row.identifier);
      continue;
    }
    // result はDay0の診断結果。分岐の根拠はQ1なので同じ対応表を使う
    const question = branch === "result" ? "q1" : branch;
    const choice = CONTENT_TO_CHOICE[question][content];
    const index = choice ? BRANCH_CHOICES[question].indexOf(choice) : -1;
    if (index < 0 || !push(`${route}-d${day}-${question}-${index + 1}`, row.identifier)) {
      unmatched.push(row.identifier);
    }
  }
  return { byNode, richMenu, unmatched };
}

interface StepSpec {
  day: number;
  branch: FlowNode["branch"];
  label: string;
  /** アマギフ経路にも同じ工程があるか */
  amagift: boolean;
  unanswered?: boolean;
}

/** 通常経路の工程。Figmaのフロー図の通り。 */
const STEPS: readonly StepSpec[] = [
  { day: 0, branch: "q1", label: "診断結果", amagift: false },
  { day: 1, branch: "all", label: "診断を促す（未回答者）", amagift: false, unanswered: true },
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
  for (const route of ["v3", "oldqr"] as const) {
    for (const step of STEPS) {
      if (step.branch === "all") {
        nodes.push({ id: `${route}-d${step.day}`, day: step.day, route, branch: "all", label: step.label, column: 1.5, ...(step.unanswered ? { unanswered: true } : {}) });
        continue;
      }
      const choices = BRANCH_CHOICES[step.branch];
      choices.forEach((choice, index) => {
        nodes.push({
          id: `${route}-d${step.day}-${step.branch}-${index + 1}`,
          day: step.day,
          route,
          branch: step.branch,
          choice,
          // Day0は診断結果タイプの名前で見せる。分岐の根拠はQ1で同じ。
          label: step.day === 0 ? RESULT_TYPES[index] : `${step.label}（${choice}）`,
          column: index,
        });
      });
    }
  }
  nodes.push({ ...AMAGIFT_DAY0, id: "newqr-d0", route: "newqr", column: 1.5 });
  for (const step of STEPS) {
    if (!step.amagift) continue;
    nodes.push({ id: `newqr-d${step.day}`, day: step.day, route: "newqr", branch: "all", label: step.label, column: 1.5 });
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

export interface ScenarioStop {
  friendId: number;
  scenarioName: string;
  /** シナリオ停止日時（ISO8601）。LINYのsystemログの `stopped` */
  stoppedAt: string;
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

export interface RouteSummary {
  route: FlowRoute;
  /** シナリオを開始した人数。工程の分母の上限 */
  started: number;
  /** うち診断の分岐が決まっている人数（Q1に回答済み）。アマギフ経路は分岐が無いので started と同じ */
  branched: number;
  /** branched / started。回答していない人は分岐のある工程の分母に入らない */
  branchRate: number | null;
}

/**
 * シナリオ単位の合計。図を見なくても経路どうしを並べて比べられるようにする。
 *
 * **`delivered` は人数ではなく延べ通数。** 1人が11工程ぶん受け取れば11と数える。
 * 分岐のある工程は回答者しか入らないので、延べ通数は「流入数 × 工程数」にはならない。
 */
export interface RouteTotals {
  route: FlowRoute;
  /** 延べ配信数。各工程の配信数の合計 */
  delivered: number;
  /** 延べ離脱数。各工程で「その日より前に抜けていた」人の合計 */
  left: number;
  clicks: number;
  cv: number;
  /** cv / clicks。LPに来た人のうち買った割合 */
  cvr: number | null;
  /** cv / delivered。配信1通あたりの成果 */
  cvrOnDelivered: number | null;
  /** 識別子が1本でも割り当たっている工程があるか。false ならアクセス・CVは測れていない */
  measured: boolean;
}

/** リッチメニューは工程の配信ではないので入らない（deriveIdentifiers が別枠にしている）。 */
export function routeTotals(nodes: readonly FlowNodeMetrics[]): RouteTotals[] {
  return (["v3", "oldqr", "newqr"] as const).map((route) => {
    const rows = nodes.filter((node) => node.route === route);
    const sum = (pick: (node: FlowNodeMetrics) => number) => rows.reduce((total, node) => total + pick(node), 0);
    const delivered = sum((node) => node.reached);
    const clicks = sum((node) => node.clicks);
    const cv = sum((node) => node.cv);
    return {
      route,
      delivered,
      left: sum((node) => node.left),
      clicks,
      cv,
      cvr: clicks ? cv / clicks : null,
      cvrOnDelivered: delivered ? cv / delivered : null,
      measured: rows.some((node) => node.measured),
    };
  });
}

export interface BlockEvent {
  friendId: number;
  blockedAt: string;
}

export interface FlowNodeMetrics extends FlowNode {
  /**
   * ⚠️ 理論値。シナリオ開始からday日が経過し、分岐条件にも合い、
   * **その日が来る前に停止もブロックもしていない**人数。
   * LINYに配信実績のエンドポイントが無いため、実際に何通出たかではない。
   */
  reached: number;
  /** day日が来る前にシナリオを停止した / ブロックした人数。reached の外。 */
  left: number;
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
  /**
   * この工程からブロックした人数。
   * **「この工程の配信が原因」ではなく「この工程まで来て、次の工程の前に離脱した」という意味。**
   * 窓は シナリオ開始 + day日 から、次の工程の day日 まで（最後の工程は以降すべて）。
   */
  blocked: number;
  /** blocked / reached */
  blockRate: number | null;
}

const DAY_MS = 86400000;
const JST_OFFSET_MS = 9 * 3600000;

export interface FlowDateRange {
  dateFrom?: string;
  dateTo?: string;
}

/** `YYYY-MM-DD` 形式かつ実在する暦日かを判定する */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
}

/** ISO8601タイムスタンプをJSTの暦日（`YYYY-MM-DD`）に変換する */
export function jstDateFromIso(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  return new Date(time + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/** JST暦日が指定された `[dateFrom, dateTo]`（両端含む）に収まるかを返す */
export function isDateInRange(day: string, range?: FlowDateRange): boolean {
  if (!range?.dateFrom && !range?.dateTo) return true;
  if (!day) return false;
  if (range.dateFrom && day < range.dateFrom) return false;
  if (range.dateTo && day > range.dateTo) return false;
  return true;
}

/** `dateTo` が指定されている場合、その日のJST終端と現在時刻の早い方を集計基準時点にする */
export function effectiveAsOfForRange(nowIso: string, dateTo?: string): string {
  if (!dateTo || !isIsoDate(dateTo)) return nowIso;
  const endOfTo = Date.parse(`${dateTo}T23:59:59.999+09:00`);
  const now = Date.parse(nowIso);
  if (Number.isNaN(endOfTo) || Number.isNaN(now)) return nowIso;
  return endOfTo < now ? new Date(endOfTo).toISOString() : nowIso;
}

/**
 * 工程ごとの数字を出す。
 *
 * **`measured: false` の工程は「0件」ではなく「測れていない」。** 画面で区別すること。
 * 計測URLとして登録されていないURLはLINYのログに出ないため、クリックが実際にあっても0になる。
 */
/**
 * 経路ごとの開始人数と、診断に回答した人数。
 *
 * **分岐のある工程の分母は「回答した人」だけになる。** 開始しただけで診断に答えていない人は
 * どの分岐にも入らないので、工程の数字を足しても開始人数には届かない。
 * 画面に両方出さないと「なぜ減っているのか」が分からなくなる。
 */
export function routeSummaries(
  starts: readonly ScenarioStart[],
  choices: readonly FriendChoices[],
): RouteSummary[] {
  const answered = new Set(choices.filter((c) => c.q1).map((c) => c.friendId));
  const byRoute: Record<FlowRoute, Set<number>> = { v3: new Set(), oldqr: new Set(), newqr: new Set() };
  for (const start of starts) {
    const route = classifyScenarioRoute(start.scenarioName);
    if (route) byRoute[route].add(start.friendId);
  }
  return (["v3", "oldqr", "newqr"] as const).map((route) => {
    const members = byRoute[route];
    // アマギフ経路は診断に入らないので分岐の概念が無い
    const branched = route === "newqr"
      ? members.size
      : [...members].filter((id) => answered.has(id)).length;
    return {
      route,
      started: members.size,
      branched,
      branchRate: members.size ? branched / members.size : null,
    };
  });
}

export function flowMetrics(options: {
  starts: readonly ScenarioStart[];
  choices: readonly FriendChoices[];
  accesses: readonly UrlAccess[];
  /** 識別子ごとのクリック数 / LPアクセス数（指定時は accesses より優先） */
  clicksByIdentifier?: Readonly<Record<string, number>>;
  /** 識別子ごとのCV数（ECforce側） */
  cvByIdentifier: Readonly<Record<string, number>>;
  identifiers: IdentifierMap;
  /** ブロック日時。工程別の離脱を出すのに使う。省略すると blocked は0になる */
  blocks?: readonly BlockEvent[];
  /** シナリオ停止。省略すると停止による離脱を数えられず、配信数が過大になる */
  stops?: readonly ScenarioStop[];
  asOf: string;
}): FlowNodeMetrics[] {
  const { starts, choices, accesses, clicksByIdentifier, cvByIdentifier, identifiers, blocks = [], stops = [], asOf } = options;
  const limit = Date.parse(asOf);
  const choiceOf = new Map(choices.map((c) => [c.friendId, c]));

  // シナリオ開始は経路ごとに1人1回にする（同じ経路に複数回入った場合は最初を使う）
  const firstStart = new Map<string, number>();
  for (const start of starts) {
    const route = classifyScenarioRoute(start.scenarioName);
    if (!route) continue;
    const key = `${start.friendId}:${route}`;
    const at = Date.parse(start.startedAt);
    if (Number.isNaN(at)) continue;
    const held = firstStart.get(key);
    if (held === undefined || at < held) firstStart.set(key, at);
  }
  // 停止も経路ごと。開始より前の停止（前の周回のもの）は無視する
  const firstStop = new Map<string, number>();
  for (const stop of stops) {
    const route = classifyScenarioRoute(stop.scenarioName);
    if (!route) continue;
    const key = `${stop.friendId}:${route}`;
    const at = Date.parse(stop.stoppedAt);
    if (Number.isNaN(at)) continue;
    const startedAt = firstStart.get(key);
    if (startedAt === undefined || at <= startedAt) continue;
    const held = firstStop.get(key);
    if (held === undefined || at < held) firstStop.set(key, at);
  }
  const byRoute: Record<FlowRoute, { friendId: number; startedAt: number; stoppedAt?: number }[]> = { v3: [], oldqr: [], newqr: [] };
  for (const [key, at] of firstStart) {
    const sep = key.indexOf(":");
    const friendId = Number(key.slice(0, sep));
    const route = key.slice(sep + 1) as FlowRoute;
    byRoute[route].push({ friendId, startedAt: at, stoppedAt: firstStop.get(key) });
  }

  // 同じ友だちが複数回ブロックしていても最初だけ使う（離脱は1回と数える）
  const firstBlock = new Map<number, number>();
  for (const block of blocks) {
    const at = Date.parse(block.blockedAt);
    if (Number.isNaN(at)) continue;
    const held = firstBlock.get(block.friendId);
    if (held === undefined || at < held) firstBlock.set(block.friendId, at);
  }
  // 工程の窓の上端 = 次の工程のDay。最後の工程は上限なし
  const nextDayOf: Record<FlowRoute, Map<number, number>> = { v3: new Map(), oldqr: new Map(), newqr: new Map() };
  for (const route of ["v3", "oldqr", "newqr"] as const) {
    const days = routeDays(route);
    days.forEach((day, index) => {
      nextDayOf[route].set(day, index + 1 < days.length ? days[index + 1] : Number.POSITIVE_INFINITY);
    });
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
    const upper = nextDayOf[node.route].get(node.day) ?? Number.POSITIVE_INFINITY;
    let reached = 0;
    let pending = 0;
    let left = 0;
    let blocked = 0;
    for (const member of members) {
      if (node.unanswered && choiceOf.get(member.friendId)?.q1) continue;
      if (node.choice) {
        const held = choiceOf.get(member.friendId);
        const answer = held?.[node.branch as "q1" | "q2" | "q3"];
        if (answer !== node.choice) continue;
      }
      const dayAt = member.startedAt + node.day * DAY_MS;
      if (dayAt > limit) {
        pending += 1;
        continue;
      }
      const blockedAt = firstBlock.get(member.friendId);
      // 停止とブロックの早い方。その日が来る前に抜けていたなら配信されていない
      const leftAt = Math.min(member.stoppedAt ?? Infinity, blockedAt ?? Infinity);
      if (leftAt <= dayAt) {
        left += 1;
        continue;
      }
      reached += 1;
      if (blockedAt !== undefined) {
        const elapsed = (blockedAt - member.startedAt) / DAY_MS;
        if (elapsed >= node.day && elapsed < upper) blocked += 1;
      }
    }
    const ids = identifiers[node.id] ?? [];
    let clicks = 0;
    const friends = new Set<number>();
    let cv = 0;
    for (const id of ids) {
      if (clicksByIdentifier) {
        clicks += clicksByIdentifier[id] ?? 0;
      } else {
        const held = clicksBy.get(id);
        if (held) {
          clicks += held.count;
          for (const f of held.friends) friends.add(f);
        }
      }
      cv += cvByIdentifier[id] ?? 0;
    }
    return {
      ...node,
      reached,
      pending,
      left,
      clicks,
      clickFriends: friends.size,
      cv,
      clickRate: reached ? clicks / reached : null,
      cvr: clicks ? cv / clicks : null,
      cvrOnReach: reached ? cv / reached : null,
      identifiers: ids,
      measured: ids.length > 0,
      blocked,
      blockRate: reached ? blocked / reached : null,
    };
  });
}
