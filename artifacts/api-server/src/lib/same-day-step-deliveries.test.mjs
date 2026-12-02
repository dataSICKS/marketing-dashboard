import assert from "node:assert/strict";
import test from "node:test";
import { analyzeSameDayStepDeliveries } from "./same-day-step-deliveries.ts";
import { filterByKind, scenarioKinds, summarizeScenarios } from "./ma-scenario-kind.ts";

const event = (customerCode, date, nodeId, scenarioName = "step") =>
  ({ customerCode, date, nodeId, scenarioName, templateName: "T" });
const run = (events, filters = {}) => analyzeSameDayStepDeliveries(events, filters, "2026-12-03T00:00:00Z");
test("counts each same-day email, distinguishes unique customers from customer-days, and splits cross-scenario pairs", () => {
  const rows = [
    event("001", "2026-07-01", "a"), event("001", "2026-07-01", "b", "other"),
    event("001", "2026-07-02", "a"), event("001", "2026-07-02", "b"), event("001", "2026-07-02", "c"),
    event("002", "2026-07-01", "a"),
    event("001", "2026-08-01", "a"), event("001", "2026-08-01", "b"),
  ];
  const r = run(rows);
  assert.deepEqual(r.summary, { recipientCustomers: 2, deliveries: 8, affectedCustomers: 1,
    affectedCustomerDays: 3, affectedDeliveries: 7, crossScenarioCustomerDays: 1, maxPerCustomer: 3 });
  assert.deepEqual(r.distribution, [{ sendCount: 2, customerDays: 2, deliveries: 4 }, { sendCount: 3, customerDays: 1, deliveries: 3 }]);
  assert.equal(r.monthly[0].metrics.affectedCustomers, 1);
  assert.equal(r.monthly[1].metrics.affectedCustomers, 1);
  assert.equal(r.summary.affectedCustomers, 1, "never add monthly unique customers to get period uniques");
  assert.equal(r.daily.reduce((n, d) => n + d.metrics.affectedDeliveries, 0), 7);
});
test("includes both date boundaries and fills internal missing dates with zeroes, but not beyond coverage", () => {
  const rows = [event("a", "2026-07-01", "1"), event("a", "2026-07-03", "1"), event("a", "2026-07-03", "2")];
  const r = run(rows, { from: "2026-06-01", to: "2026-08-01" });
  assert.deepEqual(r.daily.map((d) => d.period), ["2026-07-01", "2026-07-02", "2026-07-03"]);
  assert.equal(r.daily[1].metrics.deliveries, 0);
  assert.equal(run(rows, { from: "2026-07-03", to: "2026-07-03" }).summary.affectedDeliveries, 2);
  assert.deepEqual(run(rows, { from: "2026-08-01" }).daily, []);
});
test("same-node repeats alone do not imply multiple steps; repeats are retained within qualifying groups", () => {
  const rows = [event("a", "2026-07-01", "1"), event("a", "2026-07-01", "1")];
  assert.equal(run(rows).summary.affectedCustomers, 0);
  assert.equal(run(rows).summary.deliveries, 2);
  rows.push(event("a", "2026-07-01", "2"));
  assert.equal(run(rows).summary.affectedDeliveries, 3);
  assert.equal(run([event("a", "2026-07-01", ""), event("a", "2026-07-01", "")]).summary.affectedCustomers, 0);
});
test("scenario kind is classified using full history before date filtering; blasts never create a multi-step pair", () => {
  const rows = [event("a", "2026-07-01", "1", "long"), event("b", "2026-08-01", "1", "long"),
    event("a", "2026-07-01", "2", "blast"), event("b", "2026-07-01", "2", "blast")];
  const steps = filterByKind(rows, scenarioKinds(summarizeScenarios(rows)), "step");
  const r = run(steps, { from: "2026-07-01", to: "2026-07-01" });
  assert.equal(r.summary.deliveries, 1);
  assert.equal(r.summary.affectedCustomers, 0);
});
test("empty history and invalid records do not invent counts, identifiers, or a covered period", () => {
  const r = run([event("", "2026-07-01", "1"), event("a", "2026-02-30", "1")]);
  assert.equal(r.availableFrom, null);
  assert.equal(r.summary.deliveries, 0);
  assert.deepEqual(r.daily, []);
  assert.deepEqual(r.monthly, []);
  assert.deepEqual(r.distribution, []);
  assert.ok(!JSON.stringify(run([event("private-code", "2026-07-01", "1")])).includes("private-code"));
});
