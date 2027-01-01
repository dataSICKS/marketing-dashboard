import { createClient } from "@supabase/supabase-js";
import type { ScenarioStart, ScenarioStop, UrlAccess, FriendChoices, UrlMasterRow, BlockEvent, FlowDateRange } from "./liny-scenario-flow.js";
import { isDateInRange, jstDateFromIso, SCENARIO_NAMES } from "./liny-scenario-flow.js";
import type { FriendRow, TagEventRow } from "./liny-tag-cv.js";
import { logger } from "./logger.js";
import { fetchEcfLpAccessCv, type EcfLpRow } from "./ecf-lp-supabase.js";

/**
 * LINY由来のテーブルを読む。書き込みは `liny-api/sync.py`（ローカルcron）が担当で、
 * サーバー側は読むだけ。
 *
 * - `liny_scenario_event`  … シナリオの登録/開始/停止/読了（systemログ由来）
 * - `liny_url_access`      … 計測URLへのアクセス（クリック数の実測）
 * - `liny_friend_tag`      … 今のタグ保有（診断の分岐判定に使う）
 * - `liny_tag`             … タグ名
 * - `line_url_cv`          … ECforce側の識別子別CV
 * - `line_url_master`      … 配信URLのマスタ。工程と識別子の対応をここから導く
 * - `liny_friend_event`    … 友だちの追加・ブロック（日時つき）
 * - `liny_friend`          … 友だちの追加日時。コホートの分母
 */

/** Supabaseは1回のリクエストで1000行までしか返さない。並列ページングする。 */
const PAGE = 1000;
const PAGE_CONCURRENCY = 8;
const CACHE_TTL_MS = 5 * 60 * 1000;

function client() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL または SUPABASE_SERVICE_ROLE_KEY が設定されていません");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

type SelectQuery = ReturnType<ReturnType<ReturnType<typeof client>["from"]>["select"]>;

async function pageAll<T>(
  table: string,
  columns: string,
  refine?: (query: SelectQuery) => SelectQuery,
): Promise<T[]> {
  const supabase = client();
  const firstBase = supabase
    .from(table)
    .select(columns, { count: "exact" })
    .range(0, PAGE - 1) as SelectQuery;
  const { data: firstData, count, error: firstError } = await (refine ? refine(firstBase) : firstBase);
  if (firstError) {
    logger.error({ error: firstError, table }, "Supabase LINY read failed");
    throw new Error(`${table} の読み取りに失敗しました: ${firstError.message}`);
  }
  const firstBatch = (firstData ?? []) as unknown as T[];
  if (firstBatch.length < PAGE || (count !== null && count <= PAGE)) {
    return firstBatch;
  }

  const total = count ?? firstBatch.length;
  const offsets: number[] = [];
  for (let from = PAGE; from < total; from += PAGE) offsets.push(from);

  const pages: T[][] = new Array(offsets.length);
  for (let i = 0; i < offsets.length; i += PAGE_CONCURRENCY) {
    const slice = offsets.slice(i, i + PAGE_CONCURRENCY);
    const results = await Promise.all(
      slice.map(async (from) => {
        const base = supabase.from(table).select(columns).range(from, from + PAGE - 1) as SelectQuery;
        const { data, error } = await (refine ? refine(base) : base);
        if (error) {
          logger.error({ error, table }, "Supabase LINY read failed");
          throw new Error(`${table} の読み取りに失敗しました: ${error.message}`);
        }
        return (data ?? []) as unknown as T[];
      }),
    );
    results.forEach((batch, idx) => {
      pages[i + idx] = batch;
    });
  }
  return [firstBatch, ...pages].flat();
}

export interface LinyFlowSources {
  starts: ScenarioStart[];
  /** シナリオ停止。配信数から「その日より前に抜けた人」を外すのに使う */
  stops: ScenarioStop[];
  accesses: UrlAccess[];
  choices: FriendChoices[];
  /** 識別子ごとのLPアクセス数（ECforce / GAS_IR_RAW_ECF 由来・全期間） */
  clicksByIdentifier: Record<string, number>;
  /** 識別子ごとの受注ベースCV数（ECforce / GAS_IR_RAW_ECF 由来・全期間） */
  cvByIdentifier: Record<string, number>;
  /** 配信URLのマスタ。工程への割り当ては deriveIdentifiers が決める */
  urlMaster: UrlMasterRow[];
  /** ブロック日時。is_blocked のスナップショットでは出せない指標に使う */
  blocks: BlockEvent[];
  /** コホートの分母。全友だちの追加日時 */
  friends: FriendRow[];
  /** どのシナリオが何件あるか。識別子の割り当てがまだでも実態を見せるため */
  scenarioCounts: { name: string; event: string; count: number }[];
}

/** `診断Q1：磨き残し対策` → `{ question: "q1", choice: "磨き残し対策" }` */
const SURVEY_TAG = /^診断Q([1-3])[：:](.+)$/;

type DiagnosisSummaryResult = {
  totalFriends: number;
  answeredFriends: number;
  unansweredFriends: number;
  unmatchedAnswerFriends: number;
  answeredCv: number;
  unansweredCv: number;
  answeredCvr: number | null;
  unansweredCvr: number | null;
  cvrDiff: number | null;
  subscriptionStatus: "connected" | "not_connected";
  scenarioStartedAt: string | null;
  asOf: string;
};

let diagnosisCache: { value: DiagnosisSummaryResult; expires: number } | null = null;
let diagnosisInFlight: Promise<DiagnosisSummaryResult> | null = null;

async function fetchLinyDiagnosisSummaryFresh(): Promise<DiagnosisSummaryResult> {
  const supabase = client();
  const [tags, startEventRes, ecfLpRows, masterRows] = await Promise.all([
    pageAll<{ tag_id: number; name: string }>("liny_tag", "tag_id,name", (q) => q.order("tag_id")),
    supabase
      .from("liny_scenario_event")
      .select("occurred_at")
      .in("scenario_name", [...SCENARIO_NAMES])
      .eq("event", "started")
      .order("occurred_at", { ascending: true })
      .limit(1),
    fetchEcfLpAccessCv(),
    pageAll<{ identifier: string }>("line_url_master", "identifier", (q) => q.order("identifier")),
  ]);
  if (startEventRes.error) {
    logger.error({ error: startEventRes.error }, "Supabase liny_scenario_event start lookup failed");
    throw new Error(`診断シナリオの開始日時取得に失敗しました: ${startEventRes.error.message}`);
  }
  const scenarioStartedAt = (startEventRes.data?.[0] as { occurred_at?: string } | undefined)?.occurred_at ?? null;
  if (!scenarioStartedAt) {
    return {
      totalFriends: 0,
      answeredFriends: 0,
      unansweredFriends: 0,
      unmatchedAnswerFriends: 0,
      answeredCv: 0,
      unansweredCv: 0,
      answeredCvr: null,
      unansweredCvr: null,
      cvrDiff: null,
      subscriptionStatus: "connected",
      scenarioStartedAt: null,
      asOf: new Date().toISOString(),
    };
  }

  const q1Ids = tags.filter((tag) => /^診断Q1[：:](.+)$/.test(tag.name.trim()))
    .map((tag) => tag.tag_id);
  // Missing tag definitions must not turn the entire population into "unanswered".
  if (!q1Ids.length) throw new Error("診断Q1のタグ定義が取得できませんでした");

  const [friendCountRes, answers] = await Promise.all([
    supabase
      .from("liny_friend")
      .select("friend_id", { count: "exact", head: true })
      .gte("created_at", scenarioStartedAt),
    pageAll<{ friend_id: number }>(
      "liny_friend_tag", "friend_id",
      (q) => q.in("tag_id", q1Ids).order("friend_id"),
    ),
  ]);
  if (friendCountRes.error || friendCountRes.count === null) {
    logger.error({ error: friendCountRes.error }, "Supabase liny_friend count failed");
    throw new Error(`liny_friend の件数取得に失敗しました: ${friendCountRes.error?.message ?? "count is null"}`);
  }
  const totalFriends = friendCountRes.count;
  const uniqueAnswerIds = [...new Set(answers.map((a) => a.friend_id))];

  // Verify answered friend_ids exist in liny_friend and check created_at >= scenarioStartedAt.
  const CHUNK = 500;
  const existingFriends = new Map<number, string>();
  const chunks: number[][] = [];
  for (let i = 0; i < uniqueAnswerIds.length; i += CHUNK) {
    chunks.push(uniqueAnswerIds.slice(i, i + CHUNK));
  }
  const chunkResults = await Promise.all(
    chunks.map(async (chunk) => {
      const { data, error } = await supabase
        .from("liny_friend")
        .select("friend_id,created_at")
        .in("friend_id", chunk);
      if (error) {
        logger.error({ error }, "Supabase liny_friend lookup failed");
        throw new Error(`liny_friend の照合に失敗しました: ${error.message}`);
      }
      return (data ?? []) as { friend_id: number; created_at: string }[];
    }),
  );
  for (const rows of chunkResults) {
    for (const row of rows) existingFriends.set(row.friend_id, row.created_at);
  }

  const startMs = Date.parse(scenarioStartedAt);
  let answeredFriends = 0;
  let unmatchedAnswerFriends = 0;
  for (const id of uniqueAnswerIds) {
    const createdAt = existingFriends.get(id);
    if (!createdAt) {
      unmatchedAnswerFriends += 1;
    } else if (Date.parse(createdAt) >= startMs) {
      answeredFriends += 1;
    }
  }
  const unansweredFriends = Math.max(0, totalFriends - answeredFriends);

  // Count ECforce LP order-based CV (same definition as 診断シナリオ) from the scenario start date onward.
  const startDateJst = jstDateFromIso(scenarioStartedAt);
  const lineMasterIds = new Set(masterRows.map((m) => m.identifier));
  let answeredCv = 0;
  let unansweredCv = 0;
  for (const row of ecfLpRows) {
    if (startDateJst && row.adDate < startDateJst) continue;
    const isLineUrl = lineMasterIds.has(row.adUrl) || /LINE/.test(row.adUrlGroupName ?? "");
    if (!isLineUrl) continue;
    if (row.adUrl.toLowerCase().includes("shindan")) {
      answeredCv += row.cvOrder;
    } else {
      unansweredCv += row.cvOrder;
    }
  }
  const answeredCvr = answeredFriends > 0 ? answeredCv / answeredFriends : null;
  const unansweredCvr = unansweredFriends > 0 ? unansweredCv / unansweredFriends : null;
  const cvrDiff = answeredCvr !== null && unansweredCvr !== null ? answeredCvr - unansweredCvr : null;

  return {
    totalFriends,
    answeredFriends,
    unansweredFriends,
    unmatchedAnswerFriends,
    answeredCv,
    unansweredCv,
    answeredCvr,
    unansweredCvr,
    cvrDiff,
    subscriptionStatus: "connected",
    scenarioStartedAt,
    asOf: new Date().toISOString(),
  };
}

/** Read only the small inputs needed by the diagnosis comparison (cached 5 min). */
export async function loadLinyDiagnosisSummary(force = false): Promise<DiagnosisSummaryResult> {
  if (!force && diagnosisCache && diagnosisCache.expires > Date.now()) {
    return diagnosisCache.value;
  }
  if (diagnosisInFlight) return diagnosisInFlight;
  const request = fetchLinyDiagnosisSummaryFresh();
  diagnosisInFlight = request;
  try {
    const value = await request;
    diagnosisCache = { value, expires: Date.now() + CACHE_TTL_MS };
    return value;
  } finally {
    diagnosisInFlight = null;
  }
}

interface RawLinyFlowSources {
  rawEvents: { friend_id: number; scenario_name: string; event: string; occurred_at: string }[];
  choices: FriendChoices[];
  ecfLpRows: EcfLpRow[];
  urlMaster: UrlMasterRow[];
  blockRows: { friend_id: number; occurred_at: string }[];
  friendRows: { friend_id: number; created_at: string; is_blocked: boolean }[];
}

let flowRawCache: { value: RawLinyFlowSources; expires: number } | null = null;
let flowRawInFlight: Promise<RawLinyFlowSources> | null = null;

export function clearLinyFlowCache(): void {
  flowRawCache = null;
  diagnosisCache = null;
  cvCohortsCache.clear();
}

async function fetchRawLinyFlowSources(): Promise<RawLinyFlowSources> {
  // Run all independent table reads in parallel; chain survey tag links right after tags.
  const choicesPromise = (async () => {
    const tags = await pageAll<{ tag_id: number; name: string }>("liny_tag", "tag_id,name", (q) => q.order("tag_id"));
    const surveyTags = new Map<number, { question: "q1" | "q2" | "q3"; choice: string }>();
    for (const tag of tags) {
      const match = SURVEY_TAG.exec(tag.name.trim());
      if (match) {
        surveyTags.set(tag.tag_id, {
          question: `q${match[1]}` as "q1" | "q2" | "q3",
          choice: match[2].trim(),
        });
      }
    }
    const ids = [...surveyTags.keys()];
    const links = ids.length
      ? await pageAll<{ friend_id: number; tag_id: number }>(
          "liny_friend_tag", "friend_id,tag_id", (q) => q.in("tag_id", ids).order("friend_id").order("tag_id"))
      : [];
    const byFriend = new Map<number, FriendChoices>();
    for (const link of links) {
      const tag = surveyTags.get(link.tag_id);
      if (!tag) continue;
      const held = byFriend.get(link.friend_id) ?? { friendId: link.friend_id };
      held[tag.question] = tag.choice;
      byFriend.set(link.friend_id, held);
    }
    return [...byFriend.values()];
  })();

  const [rawEvents, choices, ecfLpRows, masterRows, blockRows, friendRows] = await Promise.all([
    pageAll<{ friend_id: number; scenario_name: string; event: string; occurred_at: string }>(
      "liny_scenario_event", "friend_id,scenario_name,event,occurred_at", (q) => q.order("occurred_at")),
    choicesPromise,
    fetchEcfLpAccessCv(),
    pageAll<{ identifier: string; message_pack: string | null; route: string | null }>(
      "line_url_master", "identifier,message_pack,route", (q) => q.order("identifier")),
    pageAll<{ friend_id: number; occurred_at: string }>(
      "liny_friend_event", "friend_id,occurred_at", (q) => q.eq("event", "block").order("occurred_at")),
    pageAll<{ friend_id: number; created_at: string; is_blocked: boolean }>(
      "liny_friend", "friend_id,created_at,is_blocked", (q) => q.order("friend_id")),
  ]);

  return {
    rawEvents,
    choices,
    ecfLpRows,
    urlMaster: masterRows.map((m) => ({ identifier: m.identifier, messagePack: m.message_pack, route: m.route })),
    blockRows,
    friendRows,
  };
}

async function loadRawLinyFlowSources(force = false): Promise<RawLinyFlowSources> {
  if (!force && flowRawCache && flowRawCache.expires > Date.now()) {
    return flowRawCache.value;
  }
  if (flowRawInFlight) return flowRawInFlight;
  const request = fetchRawLinyFlowSources();
  flowRawInFlight = request;
  try {
    const value = await request;
    flowRawCache = { value, expires: Date.now() + CACHE_TTL_MS };
    return value;
  } finally {
    flowRawInFlight = null;
  }
}

export async function loadLinyFlowSources(range?: FlowDateRange): Promise<LinyFlowSources> {
  const { rawEvents, choices, ecfLpRows, urlMaster, blockRows, friendRows } = await loadRawLinyFlowSources();
  const events = rawEvents.filter((e) => isDateInRange(jstDateFromIso(e.occurred_at), range));

  const clicksByIdentifier: Record<string, number> = {};
  const cvByIdentifier: Record<string, number> = {};
  for (const row of ecfLpRows) {
    if (!isDateInRange(row.adDate, range)) continue;
    clicksByIdentifier[row.adUrl] = (clicksByIdentifier[row.adUrl] ?? 0) + row.accessCount;
    cvByIdentifier[row.adUrl] = (cvByIdentifier[row.adUrl] ?? 0) + row.cvOrder;
  }

  const filteredBlocks = range?.dateTo
    ? blockRows.filter((b) => {
        const day = jstDateFromIso(b.occurred_at);
        return day !== "" && day <= range.dateTo!;
      })
    : blockRows;
  const filteredFriends = friendRows.filter((f) => isDateInRange(jstDateFromIso(f.created_at), range));

  const counts = new Map<string, number>();
  for (const event of events) {
    const key = `${event.scenario_name}\u0000${event.event}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return {
    // 分母は「開始」で取る。登録だけされて開始していない人は配信を受けていない。
    starts: events
      .filter((e) => e.event === "started")
      .map((e) => ({ friendId: e.friend_id, scenarioName: e.scenario_name, startedAt: e.occurred_at })),
    stops: events
      .filter((e) => e.event === "stopped")
      .map((e) => ({ friendId: e.friend_id, scenarioName: e.scenario_name, stoppedAt: e.occurred_at })),
    accesses: [],
    choices,
    clicksByIdentifier,
    cvByIdentifier,
    urlMaster,
    blocks: filteredBlocks.map((b) => ({ friendId: b.friend_id, blockedAt: b.occurred_at })),
    friends: filteredFriends.map((f) => ({
      friendId: f.friend_id, createdAt: f.created_at, isBlocked: f.is_blocked,
    })),
    scenarioCounts: [...counts.entries()]
      .map(([key, count]) => {
        const [name, event] = key.split("\u0000");
        return { name, event, count };
      })
      .sort((a, b) => b.count - a.count),
  };
}

export interface LinyCvCohortSources {
  cvTag: { tagId: number | null; name: string; totalEvents: number };
  friends: FriendRow[];
  events: TagEventRow[];
}

const CV_TAG_NAME = "購入完了";
const cvCohortsCache = new Map<string, { value: LinyCvCohortSources; expires: number }>();
const cvCohortsInFlight = new Map<string, Promise<LinyCvCohortSources>>();

async function fetchLinyCvCohortSourcesFresh(range?: FlowDateRange): Promise<LinyCvCohortSources> {
  const fromIso = range?.dateFrom ? `${range.dateFrom}T00:00:00+09:00` : undefined;
  const toIso = range?.dateTo ? `${range.dateTo}T23:59:59.999+09:00` : undefined;

  const [tags, friendRows] = await Promise.all([
    pageAll<{ tag_id: number; name: string }>("liny_tag", "tag_id,name", (q) => q.order("tag_id")),
    pageAll<{ friend_id: number; created_at: string; is_blocked: boolean }>(
      "liny_friend",
      "friend_id,created_at,is_blocked",
      (q) => {
        let next = q;
        if (fromIso) next = next.gte("created_at", fromIso);
        if (toIso) next = next.lte("created_at", toIso);
        return next.order("friend_id");
      },
    ),
  ]);

  const cvTagRow = tags.find((t) => t.name.trim() === CV_TAG_NAME) ?? null;
  const rawEvents = cvTagRow
    ? await pageAll<{ friend_id: number; tag_id: number; attached_at: string }>(
        "liny_tag_event",
        "friend_id,tag_id,attached_at",
        (q) => q.eq("tag_id", cvTagRow.tag_id).order("friend_id"),
      )
    : [];

  return {
    cvTag: {
      tagId: cvTagRow ? cvTagRow.tag_id : null,
      name: cvTagRow ? cvTagRow.name.trim() : CV_TAG_NAME,
      totalEvents: rawEvents.length,
    },
    friends: friendRows.map((f) => ({
      friendId: f.friend_id,
      createdAt: f.created_at,
      isBlocked: f.is_blocked,
    })),
    events: rawEvents.map((e) => ({
      friendId: e.friend_id,
      tagId: e.tag_id,
      attachedAt: e.attached_at,
    })),
  };
}

export async function loadLinyCvCohortSources(range?: FlowDateRange): Promise<LinyCvCohortSources> {
  const key = `${range?.dateFrom ?? ""}|${range?.dateTo ?? ""}`;
  const cached = cvCohortsCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  const inflight = cvCohortsInFlight.get(key);
  if (inflight) return inflight;

  const request = fetchLinyCvCohortSourcesFresh(range);
  cvCohortsInFlight.set(key, request);
  try {
    const value = await request;
    cvCohortsCache.set(key, { value, expires: Date.now() + CACHE_TTL_MS });
    return value;
  } finally {
    cvCohortsInFlight.delete(key);
  }
}

/* ======================================================================
 * 流入経路（touchpoint）1本ぶんの素材。経路「V3シール」に使う。
 * ====================================================================== */

export interface TouchpointZoneSources {
  /** 経路の名前。IDだけで引くと、経路を作り直されたときに黙って別物を数えてしまう */
  name: string | null;
  passes: { friendId: number; passedAt: string }[];
  friends: { friendId: number; createdAt: string; isBlocked: boolean }[];
  blocks: { friendId: number; occurredAt: string }[];
}

/** `in` の値をURLに全部並べると長くなりすぎるので刻む。 */
const IN_CHUNK = 300;

async function pageAllIn<T>(
  table: string,
  columns: string,
  column: string,
  values: readonly number[],
  refine?: (query: SelectQuery) => SelectQuery,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < values.length; from += IN_CHUNK) {
    const slice = values.slice(from, from + IN_CHUNK);
    rows.push(...await pageAll<T>(table, columns, (query) => {
      const narrowed = query.in(column, slice) as SelectQuery;
      return refine ? refine(narrowed) : narrowed;
    }));
  }
  return rows;
}

export async function loadTouchpointZoneSources(touchpointId: number): Promise<TouchpointZoneSources> {
  const [points, passRows] = await Promise.all([
    pageAll<{ touchpoint_id: number; name: string }>(
      "liny_touchpoint", "touchpoint_id,name", (q) => q.eq("touchpoint_id", touchpointId)),
    pageAll<{ friend_id: number; passed_at: string }>(
      "liny_touchpoint_pass", "friend_id,passed_at", (q) => q.eq("touchpoint_id", touchpointId)),
  ]);

  const friendIds = [...new Set(passRows.map((row) => row.friend_id))];
  const [friendRows, blockRows] = friendIds.length
    ? await Promise.all([
        pageAllIn<{ friend_id: number; created_at: string; is_blocked: boolean }>(
          "liny_friend", "friend_id,created_at,is_blocked", "friend_id", friendIds),
        pageAllIn<{ friend_id: number; occurred_at: string }>(
          "liny_friend_event", "friend_id,occurred_at", "friend_id", friendIds,
          (q) => q.eq("event", "block")),
      ])
    : [[], []];

  return {
    name: points[0]?.name ?? null,
    passes: passRows.map((row) => ({ friendId: row.friend_id, passedAt: row.passed_at })),
    friends: friendRows.map((row) => ({
      friendId: row.friend_id, createdAt: row.created_at, isBlocked: row.is_blocked,
    })),
    blocks: blockRows.map((row) => ({ friendId: row.friend_id, occurredAt: row.occurred_at })),
  };
}
