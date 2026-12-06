import test from "node:test";
import assert from "node:assert/strict";
import { buildStepPerformanceRows } from "./liny-step-performance.ts";

const node = (overrides = {}) => ({
  id: "normal-d2", day: 2, route: "normal", branch: "all", column: 0,
  label: "配信", reached: 100, pending: 5, clicks: 20, clickFriends: 12,
  cv: 3, cvr: 999, identifiers: ["url"], measured: true,
  blocked: 0, ...overrides,
});

test("CVR uses clicks, not estimated reach or unique clickers, and inputs stay unchanged", () => {
  const input = [node({ day: 20 }), node({ id: "first", day: 0 })];
  const before = structuredClone(input);
  const rows = buildStepPerformanceRows(input, []);
  assert.deepEqual(input, before);
  assert.deepEqual(rows.map(r => r.day), [0, 20]);
  assert.equal(rows[0].cvrValue, 3 / 20);
  assert.equal(rows[0].clickFriends, 12);
});

test("unmeasured, measured zero counts, and zero CV with positive clicks are distinct", () => {
  const rows = buildStepPerformanceRows([
    node({ id: "unknown", day: 0, measured: false }),
    node({ id: "zero", day: 1, clicks: 0, clickFriends: 0, cv: 0 }),
    node({ id: "measured", day: 2, clicks: 20, cv: 0 }),
  ], []);
  assert.equal(rows[0].chartClicks, null);
  assert.equal(rows[0].chartCv, null);
  assert.equal(rows[0].cvrValue, null);
  assert.equal(rows[1].chartClicks, 0);
  assert.equal(rows[1].chartCv, 0);
  assert.equal(rows[1].cvrValue, null);
  assert.equal(rows[2].cvrValue, 0);
});

test("same-day branches remain separate with unique category labels and correct shared flags", () => {
  const rows = buildStepPerformanceRows([
    node({ id: "b", column: 1, choice: "回答B" }),
    node({ id: "a", column: 0, choice: "回答A", identifiers: ["shared"] }),
    node({ id: "a2", column: 0, choice: "別回答A" }),
  ], ["shared"]);
  assert.deepEqual(rows.map(r => r.id), ["a", "a2", "b"]);
  assert.equal(new Set(rows.map(r => r.chartLabel)).size, 3);
  assert.equal(rows[0].shared, true);
  assert.equal(rows[1].shared, false);
  assert.equal(rows[2].shared, false);
  assert.equal(rows.length, 3);
  assert.deepEqual(buildStepPerformanceRows([], []), []);
});
