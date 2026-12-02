import assert from "node:assert/strict";
import test from "node:test";
import { analyzeStepDeliveryOutcomes } from "./step-delivery-outcomes.ts";
const event = (customerCode, date, nodeId = "1", scenarioName = "scenario") =>
  ({ customerCode, date, nodeId, scenarioName });
const out = (customerCode, optoutDate) => ({ customerCode, optoutDate });
const run = (rows, optouts = [], options = {}) => analyzeStepDeliveryOutcomes(rows, optouts, {
  from: "2026-07-01", to: "2026-07-31", observationFrom: "2026-06-01", observationTo: "2026-08-31", followupDays: 7, ...options,
});
const group = (r, key) => r.bySendCount.find((g) => g.key === key);

test("single and multiple step groups use the same fixed follow-up and explicit denominators", () => {
  const r = run([event("single", "2026-07-01"), event("multi", "2026-07-01", "1"), event("multi", "2026-07-01", "2"),
    event("later", "2026-07-01"), event("same", "2026-07-01"), event("prior", "2026-07-01")],
    [out("single", "2026-07-02"), out("multi", "2026-07-08"), out("later", "2026-07-09"),
      out("same", "2026-07-01"), out("prior", "2026-06-30")]);
  assert.deepEqual(r.summary, { opportunities: 3, customers: 3, optouts: 2, rate: 2 / 3 });
  assert.equal(group(r, "single").metrics.rate, 0.5);
  assert.equal(group(r, "multi_2").metrics.rate, 1);
  assert.equal(r.excluded.sameDayUnknown, 1);
  assert.equal(r.excluded.alreadyOptedOut, 1);
  assert.equal(group(r, "multi_7").metrics.rate, null);
});

test("overlapping mail days never give duplicate credit to a single opt-out", () => {
  const r = run([event("a", "2026-07-01"), event("a", "2026-07-03", "1"), event("a", "2026-07-03", "2"),
    event("a", "2026-07-06"), event("a", "2026-07-10")], [out("a", "2026-07-05")]);
  assert.equal(r.summary.opportunities, 1);
  assert.equal(r.summary.optouts, 1);
  assert.equal(r.excluded.overlapping, 2);
  assert.equal(r.excluded.alreadyOptedOut, 1);
  assert.equal(group(r, "multi_2").candidateOpportunities, 1);
  assert.equal(group(r, "multi_2").excludedOpportunities, 1);
  assert.equal(group(r, "multi_2").metrics.rate, null);
});

test("a customer can enter later non-overlapping windows; denominator is opportunities not unique customers", () => {
  const r = run([event("a", "2026-07-01"), event("a", "2026-07-08"), event("a", "2026-07-09"),
    event("a", "2026-07-18")], [out("a", "2026-07-20")]);
  assert.equal(r.summary.customers, 1);
  assert.equal(r.summary.opportunities, 3);
  assert.equal(r.summary.optouts, 1);
  assert.equal(r.summary.rate, 1 / 3);
  assert.equal(r.excluded.overlapping, 1);
});

test("selection is by delivery day; a full follow-up beyond selected to is included, immature and pre-observation windows are excluded", () => {
  const r = run([event("a", "2026-07-31"), event("b", "2026-07-28"), event("c", "2026-07-01"),
    event("outside", "2026-08-01")],
    [out("a", "2026-08-03"), out("b", "2026-07-29")],
    { observationFrom: "2026-07-02", observationTo: "2026-08-05" });
  assert.equal(r.summary.opportunities, 1);
  assert.equal(r.summary.optouts, 1);
  assert.equal(r.excluded.immature, 1);
  assert.equal(r.excluded.beforeObservation, 1);
});

test("changing follow-up reclassifies the entire cohort and outcome window, including a cross-month boundary", () => {
  const rows = [event("a", "2026-07-31")], outs = [out("a", "2026-08-02")];
  assert.equal(run(rows, outs, { followupDays: 1 }).summary.rate, 0);
  assert.equal(run(rows, outs, { followupDays: 3 }).summary.rate, 1);
  const unavailable = run(rows, outs, { observationTo: null });
  assert.equal(unavailable.summary.rate, null);
  assert.equal(unavailable.excluded.immature, 1);
  assert.throws(() => run(rows, outs, { followupDays: 0 }));
});

test("repeated same-node mails are not silently mixed with multiple distinct steps; different scenarios distinguish nodes", () => {
  const rows = [event("repeat", "2026-07-01"), event("repeat", "2026-07-01"),
    event("cross", "2026-07-01", "1", "a"), event("cross", "2026-07-01", "1", "b"),
    ...Array.from({ length: 9 }, (_, i) => event("nine", "2026-07-01", String(i)))];
  const r = run(rows);
  assert.equal(group(r, "repeat").metrics.opportunities, 1);
  assert.equal(group(r, "multi_2").metrics.opportunities, 1);
  assert.equal(group(r, "multi_8plus").metrics.opportunities, 1);
});

test("tables, periods and exclusions reconcile without exposing identifiers, and input order does not change the result", () => {
  const rows = [event("private-a", "2026-07-01"), event("private-a", "2026-07-02"),
    event("b", "2026-07-05"), event("b", "2026-07-15"), event("c", "2026-07-31", "1"), event("c", "2026-07-31", "2")];
  const outs = [out("b", "2026-07-17"), out("b", "2026-07-18")];
  const r = run(rows, outs);
  assert.deepEqual(run([...rows].reverse(), [...outs].reverse()), r);
  for (const key of ["opportunities", "optouts"]) {
    for (const periods of [r.daily, r.monthly]) assert.equal(periods.reduce((n, row) => n + row.metrics[key], 0), r.summary[key]);
    assert.equal(r.bySendCount.reduce((n, row) => n + row.metrics[key], 0), r.summary[key]);
  }
  assert.equal(r.bySendCount.reduce((n, row) => n + row.candidateOpportunities, 0),
    r.summary.opportunities + Object.values(r.excluded).reduce((a, b) => a + b, 0));
  for (const row of r.bySendCount) assert.equal(row.candidateOpportunities - row.excludedOpportunities, row.metrics.opportunities);
  assert.ok(!JSON.stringify(r).includes("private-a"));
  assert.equal(run([]).summary.rate, null);
  assert.equal(run([event("a", "2026-02-30"), event("", "2026-07-01")]).summary.opportunities, 0);
});
