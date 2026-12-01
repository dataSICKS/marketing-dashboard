/**
 * LINYのタグ付与履歴から「友だち追加 → CV までの日数」を出す。
 *
 * ECforceを使わずLINY単独で測れる。使うのは2つの値だけ。
 *   - `liny_friend.created_at`    … 友だち追加日時（Day0の起点）
 *   - `liny_tag_event.attached_at` … タグが付いた日時
 * 氏名もLINEのuidも要らない。friend_id はLINY内部のIDなので外部と突き合わせられない。
 *
 * **`attached_at` が本物のイベント時刻であることは実データで確認済み**（2026-12-01）。
 * ステップ配信タグが友だち追加から中央値 3.8〜19.7日後に付いており、
 * シナリオのDay設定と一致する。同日率は0%。
 *
 * **ただしタグの素性を先に見ること。** 多くのタグは「追加時点の属性」で、CVではない。
 * 例 `定期あり`(9482578) は1,198人のうち89.6%が友だち追加と同日に付いている。
 * これをCVとして扱うと、追加前から定期を持っていた人をCVに数えてしまう。
 * `tagProfile` で判定して画面に出す。
 *
 * 実行時importを持たない（型のみ）ので単体で試験できる。
 */

const DAY_MS = 86400000;
const JST_OFFSET_MS = 9 * 3600000;

/** Supabaseはtimestamptzを**UTCで返す**。JSTの日付に直さないと9時間ぶんずれる。 */
export function jstDate(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  return new Date(time + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/** JSTの年月（`2026-11`）。コホートの単位。 */
export function jstMonth(iso: string): string {
  return jstDate(iso).slice(0, 7);
}

export interface FriendRow {
  friendId: number;
  /** 友だち追加日時（ISO8601・UTC） */
  createdAt: string;
  isBlocked?: boolean;
}

export interface TagEventRow {
  friendId: number;
  tagId: number;
  /** タグ付与日時（ISO8601・UTC） */
  attachedAt: string;
}

/**
 * (友だち, タグ) ごとに**最初の**付与日時だけを残す。
 *
 * 履歴テーブルには同じ組み合わせが複数入る（2回目の購入、定期の再開、タグの付け直し）。
 * CVまでの日数は初回で測るので、ここで最小を取る。
 */
export function firstAttachment(events: readonly TagEventRow[]): Map<string, string> {
  const first = new Map<string, string>();
  for (const event of events) {
    if (!event.attachedAt) continue;
    const key = `${event.friendId}:${event.tagId}`;
    const held = first.get(key);
    if (held === undefined || event.attachedAt < held) first.set(key, event.attachedAt);
  }
  return first;
}

/** 友だち追加からタグ付与までの日数（JSTの暦日ではなく実時間の差。小数を含む）。 */
export function lagDays(createdAt: string, attachedAt: string): number | null {
  const from = Date.parse(createdAt);
  const to = Date.parse(attachedAt);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  return (to - from) / DAY_MS;
}

export type TagKind = "event" | "signup-attribute" | "mixed";

/**
 * これ以上の中央値ならイベント型とみなす日数。
 * 実データの空白（属性型の最大1.0日／イベント型の最小3.8日）の真ん中に置いている。
 */
export const EVENT_MIN_MEDIAN_DAYS = 2;

export interface TagProfile {
  tagId: number;
  holders: number;
  /** 友だち追加と同じ日に付いた割合（0〜1） */
  sameDayRate: number;
  medianLagDays: number;
  /** 付与が追加より前になっている件数。0でないならデータかタグ設定がおかしい */
  negativeLag: number;
  kind: TagKind;
  /** 判定の根拠を画面に出すための一文 */
  note: string;
}

/**
 * そのタグがCVイベントとして使えるか判定する。
 *
 * **判定は中央値で行う。同日率では分けられない。**
 * 2026-12-01に n>=30 の84タグ全部の分布を見た結果、
 *   - 同日率は 13.7% の次が 50.6% で、そこから100%まで**連続していて切れ目が無い**
 *     （`定期あり` 89.6%、`購入あり` 74.4% が中間に居座る）
 *   - 中央値は 1.0日 の次が 3.8日 で、**ここだけ綺麗に空いている**
 *     属性型 0.0〜1.0日（QR・属性判定・診断回答・リッチメニュー流入）
 *     イベント型 3.8〜74.4日（ステップ配信②〜⑦・インタビュー応募）
 * なので閾値は中央値2日。同日率は画面に出す補助情報として持つだけ。
 */
export function tagProfile(
  friends: readonly FriendRow[],
  events: readonly TagEventRow[],
  tagId: number,
): TagProfile {
  const first = firstAttachment(events.filter((event) => event.tagId === tagId));
  const lags: number[] = [];
  let negativeLag = 0;
  for (const friend of friends) {
    const attachedAt = first.get(`${friend.friendId}:${tagId}`);
    if (!attachedAt) continue;
    const lag = lagDays(friend.createdAt, attachedAt);
    if (lag === null) continue;
    if (lag < 0) negativeLag += 1;
    lags.push(lag);
  }
  lags.sort((left, right) => left - right);
  const holders = lags.length;
  const sameDay = lags.filter((lag) => lag >= 0 && lag < 1).length;
  const sameDayRate = holders ? sameDay / holders : 0;
  const middle = holders ? median(lags) : 0;
  const kind: TagKind = holders === 0 ? "mixed"
    : middle >= EVENT_MIN_MEDIAN_DAYS ? "event"
    : sameDayRate >= 0.5 ? "signup-attribute" : "mixed";
  const percent = Math.round(sameDayRate * 100);
  const note = holders === 0
    ? "一度も付与されていないため判定できません。"
    : kind === "signup-attribute"
      ? `付与までの中央値が${middle.toFixed(1)}日（同日付与${percent}%）。追加時点の属性で、CVイベントではありません。`
      : kind === "event"
        ? `友だち追加から中央値${middle.toFixed(1)}日後に付与されています。イベントとして使えます。`
        : `中央値${middle.toFixed(1)}日・同日付与${percent}%。属性とイベントのどちらなのか確認してください。`;
  return { tagId, holders, sameDayRate, medianLagDays: middle, negativeLag, kind, note };
}

function median(sorted: readonly number[]): number {
  if (sorted.length === 0) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** CVまでの日数の分布。区切りは上端を含まない。 */
export const LAG_BUCKETS: readonly { label: string; from: number; to: number }[] = [
  { label: "当日", from: 0, to: 1 },
  { label: "1〜7日", from: 1, to: 7 },
  { label: "8〜30日", from: 7, to: 30 },
  { label: "31〜90日", from: 30, to: 90 },
  { label: "91日以上", from: 90, to: Number.POSITIVE_INFINITY },
] as const;

export interface LagDistribution {
  total: number;
  medianDays: number;
  buckets: { label: string; count: number; rate: number }[];
}

export function lagDistribution(
  friends: readonly FriendRow[],
  events: readonly TagEventRow[],
  tagId: number,
): LagDistribution {
  const first = firstAttachment(events.filter((event) => event.tagId === tagId));
  const lags: number[] = [];
  for (const friend of friends) {
    const attachedAt = first.get(`${friend.friendId}:${tagId}`);
    if (!attachedAt) continue;
    const lag = lagDays(friend.createdAt, attachedAt);
    if (lag !== null && lag >= 0) lags.push(lag);
  }
  lags.sort((left, right) => left - right);
  return {
    total: lags.length,
    medianDays: median(lags),
    buckets: LAG_BUCKETS.map((bucket) => {
      const count = lags.filter((lag) => lag >= bucket.from && lag < bucket.to).length;
      return { label: bucket.label, count, rate: lags.length ? count / lags.length : 0 };
    }),
  };
}

export interface CohortRow {
  /** 友だち追加のJST年月 */
  month: string;
  /** その月に追加された友だちの総数 */
  friends: number;
  /** うち窓の日数ぶん経過している人数。**率の分母はこちら** */
  matured: number;
  /** 窓の内側にCVした人数 */
  converted: number;
  /** converted / matured。matured が0なら null */
  cvr: number | null;
  /** その月の全員が窓を満了しているか。false の月は率がまだ動く */
  complete: boolean;
}

/**
 * 友だち追加コホート別のCVR。
 *
 * **分母は「窓の日数ぶん経過した人」に限る。** 11月に追加された人を30日CVRの分母に
 * 入れると、まだCVする時間が無い人で薄まって率が下がる。これをやると必ず
 * 「最近のコホートは悪い」という嘘の結論が出る。
 */
export function cohortCvr(
  friends: readonly FriendRow[],
  events: readonly TagEventRow[],
  tagId: number,
  options: { windowDays: number; asOf: string },
): CohortRow[] {
  const { windowDays, asOf } = options;
  const limit = Date.parse(asOf);
  const first = firstAttachment(events.filter((event) => event.tagId === tagId));
  const months = new Map<string, { friends: number; matured: number; converted: number; complete: boolean }>();

  for (const friend of friends) {
    const added = Date.parse(friend.createdAt);
    if (Number.isNaN(added) || Number.isNaN(limit)) continue;
    const month = jstMonth(friend.createdAt);
    const row = months.get(month) ?? { friends: 0, matured: 0, converted: 0, complete: true };
    row.friends += 1;
    const isMatured = added + windowDays * DAY_MS <= limit;
    if (isMatured) {
      row.matured += 1;
      const attachedAt = first.get(`${friend.friendId}:${tagId}`);
      if (attachedAt) {
        const lag = lagDays(friend.createdAt, attachedAt);
        if (lag !== null && lag >= 0 && lag <= windowDays) row.converted += 1;
      }
    } else {
      row.complete = false;
    }
    months.set(month, row);
  }

  return [...months.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([month, row]) => ({
      month,
      friends: row.friends,
      matured: row.matured,
      converted: row.converted,
      cvr: row.matured ? row.converted / row.matured : null,
      complete: row.complete,
    }));
}

export interface PivotCvr {
  /** 施策前に追加された友だち */
  before: { from: string; to: string; matured: number; converted: number; cvr: number | null };
  /** 施策後に追加された友だち */
  after: { from: string; to: string; matured: number; converted: number; cvr: number | null };
  /** after − before（ポイント）。どちらかが null なら null */
  deltaPoints: number | null;
  windowDays: number;
  /** 前後の窓の日数。対称でなければ比較してはいけない */
  spanDays: number;
}

/**
 * 施策日（2026-11-24）の前後で、追加コホートのCVRを比べる。
 *
 * 前後の窓は `pivotWindows` と同じ対称の取り方にする。
 * **後ろの窓はまだ窓の日数を満了していない人が多い**ので、分母は matured に絞る。
 * 施策直後は after の matured がほとんど0になり比較できない。これは正しい振る舞い。
 */
export function pivotCvr(
  friends: readonly FriendRow[],
  events: readonly TagEventRow[],
  tagId: number,
  options: { pivot: string; asOf: string; windowDays: number },
): PivotCvr | null {
  const { pivot, asOf, windowDays } = options;
  const start = Date.parse(`${pivot}T00:00:00+09:00`);
  const end = Date.parse(`${asOf}T00:00:00+09:00`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  const spanDays = Math.floor((end - start) / DAY_MS) + 1;
  const iso = (time: number) => new Date(time + JST_OFFSET_MS).toISOString().slice(0, 10);
  const windows = {
    before: { from: iso(start - spanDays * DAY_MS), to: iso(start - DAY_MS) },
    after: { from: pivot, to: iso(start + (spanDays - 1) * DAY_MS) },
  };

  const first = firstAttachment(events.filter((event) => event.tagId === tagId));
  const limit = Date.parse(asOf.length > 10 ? asOf : `${asOf}T23:59:59+09:00`);

  const measure = (window: { from: string; to: string }) => {
    let matured = 0;
    let converted = 0;
    for (const friend of friends) {
      const day = jstDate(friend.createdAt);
      if (day < window.from || day > window.to) continue;
      const added = Date.parse(friend.createdAt);
      if (Number.isNaN(added) || added + windowDays * DAY_MS > limit) continue;
      matured += 1;
      const attachedAt = first.get(`${friend.friendId}:${tagId}`);
      if (attachedAt) {
        const lag = lagDays(friend.createdAt, attachedAt);
        if (lag !== null && lag >= 0 && lag <= windowDays) converted += 1;
      }
    }
    return { ...window, matured, converted, cvr: matured ? converted / matured : null };
  };

  const before = measure(windows.before);
  const after = measure(windows.after);
  return {
    before,
    after,
    deltaPoints: before.cvr !== null && after.cvr !== null ? after.cvr - before.cvr : null,
    windowDays,
    spanDays,
  };
}

/**
 * 診断の分岐別CV率。`診断Q1：磨き残し対策` のような選択肢タグを持つ人を分母にする。
 *
 * 分岐タグは追加時属性（同日付与）なので、CVタグとの前後関係で
 * 「診断に答えた後にCVしたか」を判定できる。
 */
export interface BranchCvr {
  branchTagId: number;
  holders: number;
  converted: number;
  cvr: number | null;
}

export function branchCvr(
  friends: readonly FriendRow[],
  events: readonly TagEventRow[],
  options: { cvTagId: number; branchTagIds: readonly number[]; windowDays?: number },
): BranchCvr[] {
  const { cvTagId, branchTagIds, windowDays } = options;
  const first = firstAttachment(events);
  return branchTagIds.map((branchTagId) => {
    let holders = 0;
    let converted = 0;
    for (const friend of friends) {
      const branchAt = first.get(`${friend.friendId}:${branchTagId}`);
      if (!branchAt) continue;
      holders += 1;
      const cvAt = first.get(`${friend.friendId}:${cvTagId}`);
      // 分岐タグが付いた後のCVだけ数える。先にCVしていた人は施策の成果ではない。
      if (!cvAt || cvAt < branchAt) continue;
      if (windowDays !== undefined) {
        const lag = lagDays(branchAt, cvAt);
        if (lag === null || lag > windowDays) continue;
      }
      converted += 1;
    }
    return { branchTagId, holders, converted, cvr: holders ? converted / holders : null };
  });
}

/**
 * 流入経路（touchpoint）の通過を、上の関数がそのまま使える形に直す。
 *
 * **CVを測るならタグより流入経路のほうが向いている。**
 *   - LINY側が元から追記型のイベントログで返す（同じ友だちの複数回通過が別の行で来る）。
 *     タグは (友だち, タグ) ごとに最新の `attached_at` しか返らない
 *   - `query_params` を持つので、サンクスページに置けば注文IDや金額も載る
 *   - **友だち追加後にも通過できる**（2026-12-01実測・`SICKS検証用` は同日率0%・中央値24.9日後）
 *
 * `tagId` の位置に `touchpointId` が入るだけなので、`tagProfile` `lagDistribution`
 * `cohortCvr` `pivotCvr` `branchCvr` はそのまま通る。
 */
export interface TouchpointPassRow {
  friendId: number;
  touchpointId: number;
  /** 通過時刻。LINYは**JST（+09:00）で返す**（`/friends` の created_at と違う） */
  passedAt: string;
}

export function fromTouchpointPasses(passes: readonly TouchpointPassRow[]): TagEventRow[] {
  return passes.map((pass) => ({
    friendId: pass.friendId,
    tagId: pass.touchpointId,
    attachedAt: pass.passedAt,
  }));
}

/**
 * 友だち追加コホート別のブロック率。
 *
 * **`is_blocked` のスナップショットでは出せない。** ブロック日時が要る
 * （`liny_friend_event` の `block`。トーク履歴の `【ブロックされました】` 由来）。
 *
 * **窓ごとに分母を変える。** 追加から7日しか経っていない人を30日窓の分母に入れると、
 * ブロックする時間が無い人で薄まって率が下がり、「最近のコホートは良い」という嘘が出る。
 */
export interface BlockWindow {
  days: number;
  /** 窓の日数ぶん経過した人数。**率の分母はこちら** */
  matured: number;
  blocked: number;
  rate: number | null;
  /** そのコホート全員が窓を満了しているか。false なら数字はまだ増える */
  complete: boolean;
}

export interface BlockCohortRow {
  /** 月なら `2026-11`、週なら週初（月曜）の `2026-11-24` */
  cohort: string;
  friends: number;
  windows: BlockWindow[];
}

/** 月曜始まりの週初（JST）。 */
export function jstWeekStart(iso: string): string {
  const day = jstDate(iso);
  if (!day) return "";
  const time = Date.parse(`${day}T00:00:00Z`);
  const weekday = new Date(time).getUTCDay();       // 0=日
  const back = (weekday + 6) % 7;                   // 月曜まで戻す日数
  return new Date(time - back * DAY_MS).toISOString().slice(0, 10);
}

export function blockCohorts(
  friends: readonly FriendRow[],
  blocks: readonly { friendId: number; blockedAt: string }[],
  options: { grain: "month" | "week"; windows: readonly number[]; asOf: string },
): BlockCohortRow[] {
  const { grain, windows, asOf } = options;
  const limit = Date.parse(asOf);

  // 同じ友だちが複数回ブロックしていても最初だけ数える
  const first = new Map<number, number>();
  for (const block of blocks) {
    const at = Date.parse(block.blockedAt);
    if (Number.isNaN(at)) continue;
    const held = first.get(block.friendId);
    if (held === undefined || at < held) first.set(block.friendId, at);
  }

  const buckets = new Map<string, { friends: number; windows: { matured: number; blocked: number; complete: boolean }[] }>();
  for (const friend of friends) {
    const added = Date.parse(friend.createdAt);
    if (Number.isNaN(added)) continue;
    const key = grain === "month" ? jstMonth(friend.createdAt) : jstWeekStart(friend.createdAt);
    const row = buckets.get(key) ?? {
      friends: 0,
      windows: windows.map(() => ({ matured: 0, blocked: 0, complete: true })),
    };
    row.friends += 1;
    const blockedAt = first.get(friend.friendId);
    windows.forEach((days, index) => {
      const slot = row.windows[index];
      if (added + days * DAY_MS <= limit) {
        slot.matured += 1;
        // 即ブロックは追加と同時刻になり差がわずかにマイナスへ振れる。0に寄せる。
        if (blockedAt !== undefined && Math.max(0, (blockedAt - added) / DAY_MS) <= days) slot.blocked += 1;
      } else {
        slot.complete = false;
      }
    });
    buckets.set(key, row);
  }

  return [...buckets.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([cohort, row]) => ({
      cohort,
      friends: row.friends,
      windows: windows.map((days, index) => {
        const slot = row.windows[index];
        return {
          days,
          matured: slot.matured,
          blocked: slot.blocked,
          rate: slot.matured ? slot.blocked / slot.matured : null,
          complete: slot.complete,
        };
      }),
    }));
}
