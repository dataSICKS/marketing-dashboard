import test from "node:test";
import assert from "node:assert/strict";
import { recentDateRange, recentMonthRange } from "./default-date-range.ts";

test("default period includes today and exactly the preceding 29 days", () => {
  assert.deepEqual(recentDateRange(new Date(2026, 10, 24, 12)), {
    from: "2026/10/26", to: "2026/11/24",
  });
});

test("ISO date inputs handle year boundaries and leap years", () => {
  assert.deepEqual(recentDateRange(new Date(2026, 0, 10, 12), "-"), {
    from: "2025-12-12", to: "2026-01-10",
  });
  assert.deepEqual(recentDateRange(new Date(2024, 2, 1, 12), "-"), {
    from: "2024-02-01", to: "2024-03-01",
  });
});

test("monthly LTV defaults cover the months containing the last 30 days", () => {
  assert.deepEqual(recentMonthRange(new Date(2026, 10, 24, 12)), {
    from: "2026-10", to: "2026-11",
  });
  assert.deepEqual(recentMonthRange(new Date(2026, 0, 31, 12)), {
    from: "2026-01", to: "2026-01",
  });
});
