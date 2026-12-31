import type { LineDailyRow } from "./line-sheet-parse.js";

/**
 * 経路「V3シール」をLINYの流入経路ログから組み立てる。
 *
 * この経路だけ**元シートに列が無い**。GASが出している「他経路」は
 * 全体CV −（タグ計CV＋リッチメニューCV）の残差で、V3の実績ではないため、
 * 画面ではこちらに差し替えて出す。残差の列は検算（`verifyLineRow`）に残す。
 *
 * 流入経路は「友だち追加の入口」ではなく、既存の友だちも何度でも通れる計測URLなので、
 * 通過者をそのまま新規として数えられない。通過日と友だち追加日が同じ日の人だけを
 * 「この経路からの友だち追加」として数えている。
 *
 * 実行時importを持たない（型のみ）ので単体で試験できる。`jstDate` を `liny-tag-cv` から
 * 借りずに持っているのはそのため。`.js` 付きのimportは `--experimental-strip-types` では解決されない。
 */

export const V3_ZONE_KEY = "v3";
export const V3_ZONE_LABEL = "V3シール";

/** 流入経路「新シールV3」（LINY管理画面で発行した計測URL）。同梱シールのQRがここを通る。 */
export const V3_TOUCHPOINT_ID = 2506237;
export const V3_TOUCHPOINT_NAME = "新シールV3";

const DAY_MS = 86400000;
const JST_OFFSET_MS = 9 * 3600000;

/** Supabaseはtimestamptzを**UTCで返す**。JSTの日付に直さないと9時間ぶんずれる。 */
function jstDate(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  return new Date(time + JST_OFFSET_MS).toISOString().slice(0, 10);
}

export interface V3PassRow { friendId: number; passedAt: string }
export interface V3FriendRow { friendId: number; createdAt: string; isBlocked: boolean }
export interface V3BlockRow { friendId: number; occurredAt: string }

export interface V3Zone {
  /** `zone: "v3"` だけを持つ日次行。日付の昇順。 */
  rows: LineDailyRow[];
  firstDate: string | null;
  lastDate: string | null;
  /** この経路からの友だち追加と判定した人数（通過者ではない） */
  friends: number;
  /** 通過ログの件数。友だち追加より多いのが普通（既存の友だちも通る） */
  passes: number;
  /** ブロック済みだがブロック日時が取れず、最終日に寄せた人数 */
  blockDateUnknown: number;
}

const EMPTY: V3Zone = { rows: [], firstDate: null, lastDate: null, friends: 0, passes: 0, blockDateUnknown: 0 };

const nextDay = (date: string): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

const bump = (counter: Map<string, number>, key: string) => counter.set(key, (counter.get(key) ?? 0) + 1);

export function buildV3Zone(
  passes: readonly V3PassRow[],
  friends: readonly V3FriendRow[],
  blocks: readonly V3BlockRow[],
  until?: string,
): V3Zone {
  const passDates = new Map<number, Set<string>>();
  for (const pass of passes) {
    const dates = passDates.get(pass.friendId) ?? new Set<string>();
    dates.add(jstDate(pass.passedAt));
    passDates.set(pass.friendId, dates);
  }

  const addedOn = new Map<number, string>();
  const blocked = new Set<number>();
  for (const friend of friends) {
    const day = jstDate(friend.createdAt);
    if (!day || !passDates.get(friend.friendId)?.has(day)) continue;
    addedOn.set(friend.friendId, day);
    if (friend.isBlocked) blocked.add(friend.friendId);
  }
  if (!addedOn.size) return { ...EMPTY, passes: passes.length };

  // ブロック日時は `liny_friend_event` にしかない（`liny_friend.is_blocked` は現在値のスナップショット）。
  // 再フォローしてまたブロックした人がいるので、いま効いているブロック＝最新の日付を採る。
  const blockedOn = new Map<number, string>();
  for (const block of blocks) {
    if (!blocked.has(block.friendId)) continue;
    const day = jstDate(block.occurredAt);
    const current = blockedOn.get(block.friendId);
    if (day && (!current || day > current)) blockedOn.set(block.friendId, day);
  }
  const blockDateUnknown = [...blocked].filter((id) => !blockedOn.has(id)).length;

  const newByDate = new Map<string, number>();
  const instantByDate = new Map<string, number>();
  for (const [friendId, day] of addedOn) {
    bump(newByDate, day);
    if (blockedOn.get(friendId) === day) bump(instantByDate, day);
  }
  const blockByDate = new Map<string, number>();
  for (const day of blockedOn.values()) bump(blockByDate, day);

  const firstDate = [...addedOn.values()].sort()[0];
  const lastDate = [until, ...addedOn.values(), ...blockedOn.values()]
    .filter((value): value is string => !!value).sort().at(-1)!;

  const rows: LineDailyRow[] = [];
  let people = 0;
  let blockTotal = 0;
  for (let day = firstDate; day <= lastDate; day = nextDay(day)) {
    const newCount = newByDate.get(day) ?? 0;
    // 日時が取れなかったぶんは最終日にまとめる。落とすと 人数 = 残存 + ブロック累計 が合わなくなる。
    const blockDelta = (blockByDate.get(day) ?? 0) + (day === lastDate ? blockDateUnknown : 0);
    people += newCount;
    blockTotal += blockDelta;
    rows.push({
      date: day,
      zones: [{
        zone: V3_ZONE_KEY,
        people,
        newCount,
        instantBlock: instantByDate.get(day) ?? 0,
        blockDelta,
        blockTotal,
        active: people - blockTotal,
        scenarioCount: null,
        // LPアクセスとCVはこの経路では測れない。配信URLもECforceの広告コードも経路を持たない。
        lpAccess: null,
        cv: null,
      }],
    });
  }

  return { rows, firstDate, lastDate, friends: addedOn.size, passes: passes.length, blockDateUnknown };
}

/**
 * 元シート由来の日次行にV3の行を重ねる。`drop` のゾーンは落とす（「他経路」を画面から外すため）。
 * V3にしか無い日付は行ごと足す。元シートの取り込みが遅れていてもV3の推移が途切れないようにする。
 */
export function mergeV3Zone(
  daily: readonly LineDailyRow[],
  v3: readonly LineDailyRow[],
  drop: readonly string[] = [],
): LineDailyRow[] {
  const dropped = new Set(drop);
  const byDate = new Map<string, LineDailyRow>();
  for (const row of daily) {
    byDate.set(row.date, { date: row.date, zones: row.zones.filter((zone) => !dropped.has(zone.zone)) });
  }
  for (const row of v3) {
    const found = byDate.get(row.date);
    if (found) found.zones = [...found.zones, ...row.zones];
    else byDate.set(row.date, { date: row.date, zones: [...row.zones] });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
