import { createClient } from "@supabase/supabase-js";
import type { ScenarioStart, UrlAccess, FriendChoices, UrlMasterRow, BlockEvent, FlowDateRange } from "./liny-scenario-flow.js";
import { isDateInRange, jstDateFromIso } from "./liny-scenario-flow.js";
import type { FriendRow } from "./liny-tag-cv.js";
import { logger } from "./logger.js";
import { summarizeDiagnosis } from "./liny-diagnosis-summary.js";
import { fetchEcfLpAccessCv } from "./ecf-lp-supabase.js";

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

type SelectQuery = ReturnType<ReturnType<ReturnType<typeof client>["from"]>["select"]>;

async function pageAll<T>(
  table: string,
  columns: string,
  refine?: (query: SelectQuery) => SelectQuery,
): Promise<T[]> {
  const supabase = client();
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const base = supabase.from(table).select(columns).range(from, from + PAGE - 1) as SelectQuery;
    const { data, error } = await (refine ? refine(base) : base);
    if (error) {
      logger.error({ error, table }, "Supabase LINY read failed");
      throw new Error(`${table} の読み取りに失敗しました: ${error.message}`);
    }
    const batch = (data ?? []) as unknown as T[];
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
}

export interface LinyFlowSources {
  starts: ScenarioStart[];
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

/** Read only the three small inputs needed by the diagnosis comparison. */
export async function loadLinyDiagnosisSummary() {
  const [tags, friends] = await Promise.all([
    pageAll<{ tag_id: number; name: string }>("liny_tag", "tag_id,name",
      (q) => q.order("tag_id")),
    pageAll<{ friend_id: number }>("liny_friend", "friend_id",
      (q) => q.order("friend_id")),
  ]);
  const q1Ids = tags.filter((tag) => /^診断Q1[：:](.+)$/.test(tag.name.trim()))
    .map((tag) => tag.tag_id);
  // Missing tag definitions must not turn the entire population into "unanswered".
  if (!q1Ids.length) throw new Error("診断Q1のタグ定義が取得できませんでした");
  const answers = await pageAll<{ friend_id: number; tag_id: number }>(
    "liny_friend_tag", "friend_id,tag_id",
    (q) => q.in("tag_id", q1Ids).order("friend_id").order("tag_id"),
  );
  return {
    ...summarizeDiagnosis(friends.map((f) => f.friend_id), answers.map((a) => a.friend_id)),
    asOf: new Date().toISOString(),
  };
}

export async function loadLinyFlowSources(range?: FlowDateRange): Promise<LinyFlowSources> {
  const [rawEvents, tags] = await Promise.all([
    pageAll<{ friend_id: number; scenario_name: string; event: string; occurred_at: string }>(
      "liny_scenario_event", "friend_id,scenario_name,event,occurred_at"),
    pageAll<{ tag_id: number; name: string }>("liny_tag", "tag_id,name"),
  ]);
  const events = rawEvents.filter((e) => isDateInRange(jstDateFromIso(e.occurred_at), range));

  // 分岐の判定に要るタグだけ引く（診断Q1〜Q3）。全友だちのタグを引くと十数万行になる。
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
        "liny_friend_tag", "friend_id,tag_id", (q) => q.in("tag_id", ids))
    : [];

  const byFriend = new Map<number, FriendChoices>();
  for (const link of links) {
    const tag = surveyTags.get(link.tag_id);
    if (!tag) continue;
    const held = byFriend.get(link.friend_id) ?? { friendId: link.friend_id };
    held[tag.question] = tag.choice;
    byFriend.set(link.friend_id, held);
  }

  const [ecfLpRows, masterRows, blockRows, friendRows] = await Promise.all([
    fetchEcfLpAccessCv(),
    pageAll<{ identifier: string; message_pack: string | null }>(
      "line_url_master", "identifier,message_pack"),
    pageAll<{ friend_id: number; occurred_at: string }>(
      "liny_friend_event", "friend_id,occurred_at", (q) => q.eq("event", "block")),
    pageAll<{ friend_id: number; created_at: string; is_blocked: boolean }>(
      "liny_friend", "friend_id,created_at,is_blocked"),
  ]);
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
    accesses: [],
    choices: [...byFriend.values()],
    clicksByIdentifier,
    cvByIdentifier,
    urlMaster: masterRows.map((m) => ({ identifier: m.identifier, messagePack: m.message_pack })),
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
