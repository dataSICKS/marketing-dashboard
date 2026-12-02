import assert from "node:assert/strict";
import test from "node:test";
import { analyzeOptoutTiming } from "./ltv-optout-analysis.ts";

const purchase = (customerCode, firstOrderMonth, subsOrderCode = customerCode) => ({
  customerCode, firstOrderMonth, subsOrderCode,
  firstProduct: "", product2: "", product3: "", product4: "", offerName: "",
  adGroupName: "", subsStatus: "", sellingUrl: "", ltv95: 0, ltv180: 0, ltv365: 0,
});
const out = (customerCode, optoutDate) => ({ customerCode, optoutDate });
const history = (rows, available = true) => ({
  rows: rows.map(([customerCode, date]) => ({ customerCode, date })),
  from: rows.map((r) => r[1]).sort()[0] ?? null,
  to: rows.map((r) => r[1]).sort().at(-1) ?? null,
  rawRows: rows.length, excludedRows: 0, duplicateRows: 0, invalidRows: 0,
  available, error: available ? null : "test outage",
});
const period = { optoutFrom: "2026-07-01", optoutTo: "2026-07-31" };
const run = (rows, optouts = [], purchases = [], filters = period, available = true) =>
  analyzeOptoutTiming(purchases, optouts, history(rows, available), filters,
    { fetchedAt: "2026-12-03T00:00:00Z", purchaseSyncedAt: null }).deliveryFunnel;

test("one cohort supplies both funnel counts, including recipients without a purchase; repeated emails count as one person", () => {
  const rows = [["001", "2026-07-01"], ["001", "2026-07-01"], ["001", "2026-07-02"],
    ["002", "2026-07-05"], ["003", "2026-07-10"], ["004", "2026-06-30"]];
  const r = run(rows, [out("001", "2026-07-03"), out("003", "2026-06-01"),
    out("004", "2026-07-01"), out("not-a-recipient", "2026-07-10")]);
  assert.equal(r.recipients, 3);
  assert.equal(r.optedOut, 1);
  assert.equal(r.rate, 1 / 3);
});
test("the same inclusive period filters deliveries AND opt-outs; later responses are not silently counted", () => {
  const rows = [["a", "2026-07-01"], ["b", "2026-07-31"], ["c", "2026-07-30"], ["d", "2026-08-01"]];
  const optouts = [out("a", "2026-07-31"), out("b", "2026-08-01"), out("c", "2026-07-31"), out("d", "2026-08-02")];
  const july = run(rows, optouts);
  assert.equal(july.recipients, 3);
  assert.equal(july.optedOut, 2);
  assert.equal(july.rate, 2 / 3);
  const august = run(rows, optouts, [], { optoutFrom: "2026-08-01", optoutTo: "2026-08-31" });
  assert.equal(august.recipients, 1);
  assert.equal(august.optedOut, 1);
});
test("purchase-month and customer filters affect both sides, without turning subscriptions into customers", () => {
  const rows = [["a", "2026-07-01"], ["b", "2026-07-01"], ["c", "2026-07-01"]];
  const purchases = [purchase("a", "2026-01-01", "sub1"), purchase("a", "2026-03-01", "sub2"), purchase("b", "2026-02-01")];
  const optouts = [out("a", "2026-07-02"), out("c", "2026-07-02")];
  const january = run(rows, optouts, purchases, { ...period, monthFrom: "2026-01", monthTo: "2026-01" });
  assert.equal(january.recipients, 1);
  assert.equal(january.optedOut, 1);
  const february = run(rows, optouts, purchases, { ...period, monthFrom: "2026-02", monthTo: "2026-02" });
  assert.equal(february.recipients, 1);
  assert.equal(february.optedOut, 0);
  assert.equal(run(rows, optouts, purchases, { ...period, customerCode: "b" }).rate, 0);
});
test("same-day first opt-outs stay ambiguous even if a later re-opt-out exists", () => {
  const rows = [["a", "2026-07-01"], ["a", "2026-07-03"], ["b", "2026-07-02"]];
  const r = run(rows, [out("a", "2026-07-01"), out("a", "2026-07-04"), out("b", "2026-07-03"), out("b", "2026-07-03")]);
  assert.equal(r.recipients, 2);
  assert.equal(r.sameDayUnknown, 1);
  assert.equal(r.optedOut, 1);
  assert.equal(r.rate, 0.5);
});
test("a delivery outage is unknown, an empty period has zero recipients and no rate, and dates are normalized", () => {
  const unavailable = run([["a", "2026-07-01"]], [out("a", "2026-07-02")], [], period, false);
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.recipients, null);
  assert.equal(unavailable.optedOut, null);
  assert.equal(unavailable.rate, null);
  const empty = run([]);
  assert.equal(empty.recipients, 0);
  assert.equal(empty.optedOut, 0);
  assert.equal(empty.rate, null);
  const normalized = run([[" 001 ", "2026/07/01"], ["002", "2026-02-30"]], [out("001", "2026/07/02")], [], { ...period, customerCode: "001" });
  assert.equal(normalized.recipients, 1);
  assert.equal(normalized.rate, 1);
});
