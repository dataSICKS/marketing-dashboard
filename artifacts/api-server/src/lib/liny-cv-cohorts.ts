import type { FriendRow, TagEventRow } from "./liny-tag-cv.js";

const DAY_MS = 86400000;
const JST_OFFSET_MS = 9 * 3600000;

function jstDate(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  return new Date(time + JST_OFFSET_MS).toISOString().slice(0, 10);
}

function jstMonth(iso: string): string {
  return jstDate(iso).slice(0, 7);
}

function jstWeekStart(iso: string): string {
  const day = jstDate(iso);
  if (!day) return "";
  const date = new Date(`${day}T00:00:00Z`);
  const dow = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dow);
  return date.toISOString().slice(0, 10);
}

function firstAttachment(events: readonly TagEventRow[]): Map<string, string> {
  const first = new Map<string, string>();
  for (const event of events) {
    if (!event.attachedAt) continue;
    const key = `${event.friendId}:${event.tagId}`;
    const held = first.get(key);
    if (held === undefined || event.attachedAt < held) first.set(key, event.attachedAt);
  }
  return first;
}

function lagDays(createdAt: string, attachedAt: string): number | null {
  const from = Date.parse(createdAt);
  const to = Date.parse(attachedAt);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  return (to - from) / DAY_MS;
}

export type CvCohortGrain = "day" | "week" | "month";

export const CV_COHORT_WINDOWS = [1, 7, 14, 30] as const;

export interface CvCohortWindowCell {
  days: number;
  matured: number;
  converted: number;
  cvr: number | null;
  complete: boolean;
}

export interface CvCohortRow {
  cohort: string;
  friends: number;
  totalCv: number;
  totalCvr: number | null;
  windows: CvCohortWindowCell[];
}

export interface CvCohortSummary {
  totalFriends: number;
  totalCv: number;
  totalCvr: number | null;
  day7Cvr: number | null;
  day30Cvr: number | null;
}

function bucketKey(createdAt: string, grain: CvCohortGrain): string {
  if (grain === "day") return jstDate(createdAt);
  if (grain === "week") return jstWeekStart(createdAt);
  return jstMonth(createdAt);
}

/**
 * 友だち追加日（日別・週別・月別）ごとの人数と、「購入完了」タグ付与日時から
 * 累計CVおよび経過日数窓（1/7/14/30日）ごとのCV・CVRを集計する。
 *
 * 窓ごとの分母は「追加からその日数が経過した人数（matured）」に限定し、
 * 未経過の友だちで率が薄まらないようにする。
 */
export function buildCvCohorts(
  friends: readonly FriendRow[],
  events: readonly TagEventRow[],
  cvTagId: number | null,
  options: {
    grain: CvCohortGrain;
    windows?: readonly number[];
    asOf: string;
  },
): { rows: CvCohortRow[]; summary: CvCohortSummary } {
  const { grain, windows = CV_COHORT_WINDOWS, asOf } = options;
  const limit = Date.parse(asOf);
  const first = cvTagId === null
    ? new Map<string, string>()
    : firstAttachment(events.filter((e) => e.tagId === cvTagId));

  type BucketAcc = {
    friends: number;
    totalCv: number;
    wins: { days: number; matured: number; converted: number; complete: boolean }[];
  };
  const buckets = new Map<string, BucketAcc>();

  let totalFriends = 0;
  let totalCv = 0;
  let day7Matured = 0;
  let day7Converted = 0;
  let day30Matured = 0;
  let day30Converted = 0;

  for (const friend of friends) {
    const added = Date.parse(friend.createdAt);
    if (Number.isNaN(added) || Number.isNaN(limit) || added > limit) continue;
    const key = bucketKey(friend.createdAt, grain);
    if (!key) continue;

    let acc = buckets.get(key);
    if (!acc) {
      acc = {
        friends: 0,
        totalCv: 0,
        wins: windows.map((days) => ({ days, matured: 0, converted: 0, complete: true })),
      };
      buckets.set(key, acc);
    }

    acc.friends += 1;
    totalFriends += 1;

    const attachedAt = cvTagId === null ? undefined : first.get(`${friend.friendId}:${cvTagId}`);
    const attachedMs = attachedAt ? Date.parse(attachedAt) : Number.NaN;
    const validCv = attachedAt !== undefined && !Number.isNaN(attachedMs) && attachedMs <= limit;
    const lag = validCv ? lagDays(friend.createdAt, attachedAt) : null;
    const isConverted = lag !== null && lag >= 0;

    if (isConverted) {
      acc.totalCv += 1;
      totalCv += 1;
    }

    for (const win of acc.wins) {
      const matured = added + win.days * DAY_MS <= limit;
      if (matured) {
        win.matured += 1;
        const convertedInWindow = isConverted && lag <= win.days;
        if (convertedInWindow) win.converted += 1;
        if (win.days === 7) {
          day7Matured += 1;
          if (convertedInWindow) day7Converted += 1;
        } else if (win.days === 30) {
          day30Matured += 1;
          if (convertedInWindow) day30Converted += 1;
        }
      } else {
        win.complete = false;
      }
    }
  }

  const rows: CvCohortRow[] = [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cohort, acc]) => ({
      cohort,
      friends: acc.friends,
      totalCv: acc.totalCv,
      totalCvr: acc.friends > 0 ? acc.totalCv / acc.friends : null,
      windows: acc.wins.map((w) => ({
        days: w.days,
        matured: w.matured,
        converted: w.converted,
        cvr: w.matured > 0 ? w.converted / w.matured : null,
        complete: w.complete,
      })),
    }));

  return {
    rows,
    summary: {
      totalFriends,
      totalCv,
      totalCvr: totalFriends > 0 ? totalCv / totalFriends : null,
      day7Cvr: day7Matured > 0 ? day7Converted / day7Matured : null,
      day30Cvr: day30Matured > 0 ? day30Converted / day30Matured : null,
    },
  };
}
