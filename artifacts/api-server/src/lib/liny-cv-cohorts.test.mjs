import test from "node:test";
import assert from "node:assert/strict";
import { buildCvCohorts } from "./liny-cv-cohorts.ts";

const CV_TAG = 10767081;

test("aggregates daily cohorts with matured denominators and window CVRs", () => {
  const friends = [
    { friendId: 1, createdAt: "2026-11-24T01:00:00Z" }, // JST 2026-11-24
    { friendId: 2, createdAt: "2026-11-24T05:00:00Z" }, // JST 2026-11-24
    { friendId: 3, createdAt: "2026-12-06T01:00:00Z" }, // JST 2026-12-06 (2 days before asOf)
  ];
  const events = [
    { friendId: 1, tagId: CV_TAG, attachedAt: "2026-11-24T12:00:00Z" }, // lag < 1d
    { friendId: 1, tagId: CV_TAG, attachedAt: "2026-11-28T12:00:00Z" }, // duplicate ignored
    { friendId: 2, tagId: CV_TAG, attachedAt: "2026-12-03T05:00:00Z" }, // lag = 9d (>7d, <=14d)
  ];
  const { rows, summary } = buildCvCohorts(friends, events, CV_TAG, {
    grain: "day",
    windows: [1, 7, 14, 30],
    asOf: "2026-12-08T14:59:59Z",
  });

  assert.equal(rows.length, 2);
  const nov24 = rows[0];
  assert.equal(nov24.cohort, "2026-11-24");
  assert.equal(nov24.friends, 2);
  assert.equal(nov24.totalCv, 2);
  assert.equal(nov24.totalCvr, 1);
  assert.deepEqual(nov24.windows[0], { days: 1, matured: 2, converted: 1, cvr: 0.5, complete: true });
  assert.deepEqual(nov24.windows[1], { days: 7, matured: 2, converted: 1, cvr: 0.5, complete: true });
  assert.deepEqual(nov24.windows[2], { days: 14, matured: 2, converted: 2, cvr: 1, complete: true });
  assert.deepEqual(nov24.windows[3], { days: 30, matured: 0, converted: 0, cvr: null, complete: false });

  const dec06 = rows[1];
  assert.equal(dec06.cohort, "2026-12-06");
  assert.equal(dec06.friends, 1);
  assert.equal(dec06.totalCv, 0);
  assert.equal(dec06.windows[0].matured, 1);
  assert.equal(dec06.windows[1].matured, 0);
  assert.equal(dec06.windows[1].cvr, null);

  assert.equal(summary.totalFriends, 3);
  assert.equal(summary.totalCv, 2);
  assert.equal(summary.day7Cvr, 0.5);
  assert.equal(summary.day30Cvr, null);
});

test("handles missing CV tag or zero events without fabricating CVRs", () => {
  const friends = [{ friendId: 10, createdAt: "2026-11-24T05:00:00Z" }];
  const { rows, summary } = buildCvCohorts(friends, [], null, {
    grain: "week",
    asOf: "2026-12-08T14:59:59Z",
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cohort, "2026-11-23"); // Monday of that JST week
  assert.equal(rows[0].totalCv, 0);
  assert.equal(rows[0].totalCvr, 0);
  assert.equal(summary.totalCv, 0);
});

test("ignores tag events dated before friend creation", () => {
  const friends = [{ friendId: 1, createdAt: "2026-11-25T00:00:00Z" }];
  const events = [{ friendId: 1, tagId: CV_TAG, attachedAt: "2026-11-24T00:00:00Z" }];
  const { rows } = buildCvCohorts(friends, events, CV_TAG, {
    grain: "month",
    asOf: "2026-12-08T14:59:59Z",
  });
  assert.equal(rows[0].cohort, "2026-11");
  assert.equal(rows[0].totalCv, 0);
});
