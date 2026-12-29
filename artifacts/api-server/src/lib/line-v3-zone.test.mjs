import assert from "node:assert/strict";
import { test } from "node:test";
import { buildV3Zone, mergeV3Zone, V3_ZONE_KEY } from "./line-v3-zone.ts";

const pass = (friendId, passedAt) => ({ friendId, passedAt });
const friend = (friendId, createdAt, isBlocked = false) => ({ friendId, createdAt, isBlocked });
const block = (friendId, occurredAt) => ({ friendId, occurredAt });

const zoneOf = (result, date) =>
  result.rows.find((row) => row.date === date)?.zones.find((zone) => zone.zone === V3_ZONE_KEY);

test("通過日と友だち追加日が同じ人だけを新規に数える", () => {
  const result = buildV3Zone(
    [pass(1, "2026-12-01T01:00:00Z"), pass(2, "2026-12-01T01:00:00Z")],
    // 2 は11月に追加済みで、12月にシールのQRをもう一度読んだだけ
    [friend(1, "2026-12-01T02:00:00Z"), friend(2, "2026-11-10T02:00:00Z")],
    [],
  );
  assert.equal(result.friends, 1);
  assert.equal(result.passes, 2);
  assert.equal(zoneOf(result, "2026-12-01").newCount, 1);
});

test("JSTで日付を揃える（UTCの15時台は翌日）", () => {
  const result = buildV3Zone(
    [pass(1, "2026-12-01T15:30:00Z")],
    [friend(1, "2026-12-01T16:00:00Z")],
    [],
  );
  assert.equal(result.firstDate, "2026-12-02");
  assert.equal(zoneOf(result, "2026-12-02").newCount, 1);
});

test("人数は累計、新規は当日、残存は人数−ブロック累計", () => {
  const result = buildV3Zone(
    [pass(1, "2026-12-01T01:00:00Z"), pass(2, "2026-12-02T01:00:00Z"), pass(3, "2026-12-02T01:00:00Z")],
    [friend(1, "2026-12-01T01:00:00Z"), friend(2, "2026-12-02T01:00:00Z"), friend(3, "2026-12-02T01:00:00Z", true)],
    [block(3, "2026-12-03T05:00:00Z")],
    "2026-12-03",
  );
  assert.deepEqual(
    result.rows.map((row) => row.date),
    ["2026-12-01", "2026-12-02", "2026-12-03"],
  );
  assert.equal(zoneOf(result, "2026-12-01").people, 1);
  assert.equal(zoneOf(result, "2026-12-02").people, 3);
  assert.equal(zoneOf(result, "2026-12-02").newCount, 2);
  assert.equal(zoneOf(result, "2026-12-03").newCount, 0);
  assert.equal(zoneOf(result, "2026-12-03").blockDelta, 1);
  assert.equal(zoneOf(result, "2026-12-03").blockTotal, 1);
  assert.equal(zoneOf(result, "2026-12-03").active, 2);
  // 「人数 = 残存 + ブロック累計」はシートの検算式と同じ形で成り立たせる
  for (const row of result.rows) {
    const zone = row.zones[0];
    assert.equal(zone.people, zone.active + zone.blockTotal);
  }
});

test("当日中のブロックは即ブロックとして数える", () => {
  const result = buildV3Zone(
    [pass(1, "2026-12-01T01:00:00Z")],
    [friend(1, "2026-12-01T01:00:00Z", true)],
    [block(1, "2026-12-01T09:00:00Z")],
  );
  assert.equal(zoneOf(result, "2026-12-01").instantBlock, 1);
  assert.equal(zoneOf(result, "2026-12-01").active, 0);
});

test("再ブロックは最新の日付を採る", () => {
  const result = buildV3Zone(
    [pass(1, "2026-12-01T01:00:00Z")],
    [friend(1, "2026-12-01T01:00:00Z", true)],
    [block(1, "2026-12-02T01:00:00Z"), block(1, "2026-12-05T01:00:00Z")],
    "2026-12-06",
  );
  assert.equal(zoneOf(result, "2026-12-02").blockTotal, 0);
  assert.equal(zoneOf(result, "2026-12-05").blockTotal, 1);
});

test("ブロック日時が無い人は最終日に寄せ、人数の内訳を崩さない", () => {
  const result = buildV3Zone(
    [pass(1, "2026-12-01T01:00:00Z")],
    [friend(1, "2026-12-01T01:00:00Z", true)],
    [],
    "2026-12-03",
  );
  assert.equal(result.blockDateUnknown, 1);
  assert.equal(zoneOf(result, "2026-12-01").active, 1);
  assert.equal(zoneOf(result, "2026-12-03").active, 0);
  assert.equal(zoneOf(result, "2026-12-03").blockTotal, 1);
});

test("ブロック済みでない人のブロック履歴は無視する", () => {
  const result = buildV3Zone(
    [pass(1, "2026-12-01T01:00:00Z")],
    // いったんブロックして戻ってきた人。いまは友だちなので残存に数える
    [friend(1, "2026-12-01T01:00:00Z", false)],
    [block(1, "2026-12-02T01:00:00Z")],
    "2026-12-03",
  );
  assert.equal(zoneOf(result, "2026-12-03").blockTotal, 0);
  assert.equal(zoneOf(result, "2026-12-03").active, 1);
});

test("該当者がいなければ空で返す", () => {
  const result = buildV3Zone([pass(1, "2026-12-01T01:00:00Z")], [], []);
  assert.deepEqual(result.rows, []);
  assert.equal(result.friends, 0);
  assert.equal(result.firstDate, null);
});

test("mergeV3Zoneは指定ゾーンを落としてV3を足す", () => {
  const daily = [{
    date: "2026-12-01",
    zones: [
      { zone: "overall", people: 10, newCount: 1, instantBlock: null, blockDelta: null, blockTotal: null, active: null, scenarioCount: null, lpAccess: null, cv: null },
      { zone: "other", people: null, newCount: null, instantBlock: null, blockDelta: null, blockTotal: null, active: null, scenarioCount: null, lpAccess: 5, cv: 2 },
    ],
  }];
  const v3 = buildV3Zone([pass(1, "2026-12-01T01:00:00Z")], [friend(1, "2026-12-01T01:00:00Z")], []);
  const merged = mergeV3Zone(daily, v3.rows, ["other"]);
  assert.deepEqual(merged[0].zones.map((zone) => zone.zone), ["overall", V3_ZONE_KEY]);
});

test("mergeV3ZoneはV3にしか無い日付を行ごと足し、日付順に並べる", () => {
  const daily = [{ date: "2026-12-02", zones: [] }];
  const v3 = buildV3Zone(
    [pass(1, "2026-12-01T01:00:00Z"), pass(2, "2026-12-03T01:00:00Z")],
    [friend(1, "2026-12-01T01:00:00Z"), friend(2, "2026-12-03T01:00:00Z")],
    [],
  );
  const merged = mergeV3Zone(daily, v3.rows);
  assert.deepEqual(merged.map((row) => row.date), ["2026-12-01", "2026-12-02", "2026-12-03"]);
  assert.equal(merged[1].zones.length, 1);
});
