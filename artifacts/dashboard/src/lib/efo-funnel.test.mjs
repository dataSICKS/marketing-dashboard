import assert from "node:assert/strict";
import test from "node:test";
import { buildEfoFunnel } from "./efo-funnel.ts";

test("address precedes contact and cumulative arrivals follow that fixed order", () => {
  const rows = buildEfoFunnel([
    { scenario: "contact", count: 20 },
    { scenario: "address", count: 10 },
    { scenario: "name", count: 30 },
    { scenario: "submission", count: 40 },
  ], { accessCount: 100, cvCount: 35 });
  assert.deepEqual(rows.map((row) => row.raw), [
    "greeting", "name", "address", "contact", "submission", "cv",
  ]);
  assert.equal(rows.find((row) => row.raw === "address").arrival, 70);
  assert.equal(rows.find((row) => row.raw === "address").rate, 0.7);
  assert.equal(rows.find((row) => row.raw === "contact").arrival, 60);
  assert.equal(rows.find((row) => row.raw === "contact").rate, 0.6);
  assert.equal(rows.at(-1).rate, 0.35);
});

test("CV uses the KPI numerator and launch denominator, not submission counts", () => {
  const rows = buildEfoFunnel([
    { scenario: "name", count: 147 },
    { scenario: "submission", count: 43 },
  ], { accessCount: 190, cvCount: 38 });
  assert.equal(rows[0].raw, "greeting");
  assert.equal(rows[0].rate, 1);
  assert.equal(rows.at(-2).name, "注文完了ボタン押下");
  assert.equal(rows.at(-2).arrival, 43);
  assert.equal(rows.at(-1).name, "CV");
  assert.equal(rows.at(-1).rate, 38 / 190);
  assert.equal(rows[0].arrival, 190, "CV must not be added into exit counts");
});

test("both patterns start at greeting even without greeting exits", () => {
  const a = buildEfoFunnel([{ scenario: "name", count: 100 }], { accessCount: 100, cvCount: 0 });
  const b = buildEfoFunnel([
    { scenario: "start", count: 1 },
    { scenario: "greeting", count: 10 },
    { scenario: "submission", count: 89 },
  ], { accessCount: 100, cvCount: 80 });
  assert.equal(a[0].raw, "greeting");
  assert.equal(b[0].raw, "greeting");
  assert.equal(b[0].rate, 0.99, "do not normalize away losses before greeting");
  assert.ok(!b.some((r) => r.raw === "start"));
});

test("unknown exits stay outside the cumulative steps but do not change the denominator", () => {
  const rows = buildEfoFunnel([
    { scenario: "unknown", count: 20 },
    { scenario: "name", count: 50 },
    { scenario: "submission", count: 30 },
  ], { accessCount: 100, cvCount: 25 });
  assert.equal(rows[0].rate, 0.8);
  assert.equal(rows.at(-1).rate, 0.25);
});

test("duplicate buckets accumulate and missing summary produces no fabricated data", () => {
  assert.deepEqual(buildEfoFunnel([], undefined), []);
  const rows = buildEfoFunnel([
    { scenario: "submission", count: 2 },
    { scenario: "submission", count: 3 },
  ], { accessCount: 10, cvCount: 4 });
  assert.equal(rows.at(-2).arrival, 5);
  assert.equal(rows.at(-1).rate, 0.4);
});

test("CV can display without step data and zero launches match the KPI's zero-rate convention", () => {
  assert.deepEqual(buildEfoFunnel([], { accessCount: 0, cvCount: 0 }), [
    { raw: "cv", name: "CV", arrival: 0, rate: 0 },
  ]);
  assert.equal(buildEfoFunnel([], { accessCount: 10, cvCount: 2 })[0].rate, 0.2);
});
