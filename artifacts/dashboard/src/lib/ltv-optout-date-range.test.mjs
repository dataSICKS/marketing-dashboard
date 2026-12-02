import { test } from "node:test";
import assert from "node:assert/strict";
import { toOptoutCalendarRange, fromOptoutCalendarRange } from "./ltv-optout-date-range.ts";

test("daily date range round-trips without timezone shifts", () => {
  const calendar = toOptoutCalendarRange("2026-11-03", "2026-12-02");
  assert.deepEqual(calendar, { from: "2026/11/03", to: "2026/12/02" });
  assert.deepEqual(fromOptoutCalendarRange(calendar), { from: "2026-11-03", to: "2026-12-02" });
});

test("month range displays entire months including leap February", () => {
  assert.deepEqual(toOptoutCalendarRange("2024-01", "2024-02", true),
    { from: "2024/01/01", to: "2024/02/29" });
  assert.deepEqual(toOptoutCalendarRange("2026-12", "2027-02", true),
    { from: "2026/12/01", to: "2027/02/28" });
});

test("selecting days for the purchase filter preserves monthly API precision", () => {
  assert.deepEqual(fromOptoutCalendarRange({ from: "2026/04/15", to: "2026/06/03" }, true),
    { from: "2026-04", to: "2026-06" });
});

test("clearing either calendar removes both date boundaries", () => {
  assert.equal(toOptoutCalendarRange("", ""), null);
  assert.deepEqual(fromOptoutCalendarRange(null), { from: "", to: "" });
  assert.deepEqual(fromOptoutCalendarRange(null, true), { from: "", to: "" });
});
