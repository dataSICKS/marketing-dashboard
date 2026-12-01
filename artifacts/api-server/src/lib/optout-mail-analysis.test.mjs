import assert from "node:assert/strict";
import test from "node:test";
import { analyzeOptoutMail, coverageAgainstAggregate } from "./optout-mail-analysis.ts";

const event = (customerCode, date, templateName = "T", nodeId = "n1", scenarioName = "S") =>
  ({ customerCode, date, templateName, nodeId, scenarioName });

const snapshot = (events) => {
  const dates = events.map((item) => item.date).sort();
  return {
    events, from: dates[0] ?? null, to: dates.at(-1) ?? null,
    rawRows: events.length, excludedRows: 0, invalidRows: 0, available: true, error: null,
  };
};

const purchase = (customerCode, firstOrderMonth, subsOrderCode = customerCode, ltv = {}) => ({
  customerCode, subsOrderCode, firstOrderMonth,
  firstProduct: "", adGroupName: "", subsStatus: "", product2: "", product3: "", product4: "",
  ltv95: ltv.ltv95 ?? 0, ltv180: ltv.ltv180 ?? 0, ltv365: ltv.ltv365 ?? 0,
  sellingUrl: "", offerName: "",
});

const out = (customerCode, optoutDate) => ({ customerCode, optoutDate });
const metadata = { purchaseSyncedAt: "2026-11-01T00:00:00Z", fetchedAt: "2026-11-23T00:00:00Z" };
const run = (events, optouts = [], purchases = [], options = {}) =>
  analyzeOptoutMail(snapshot(events), optouts, purchases,
    { minEvents: 1, today: "2026-11-23", optoutDataFrom: "2026-01-01", ...options }, metadata);

test("same-day and later deliveries are excluded from both the numerator and the denominator", () => {
  // 解除推定日は操作日時ではないので、当日の配信が解除前だったとは言えない。
  const result = run([
    event("a", "2026-03-01"), event("a", "2026-03-10"),
    event("a", "2026-03-15"), event("a", "2026-03-20"),
  ], [out("a", "2026-03-15")]);
  const reached = result.sequence.map((item) => [item.sequence, item.reached, item.churned]);
  assert.deepEqual(reached, [[1, 1, 0], [2, 1, 1]]);
  assert.equal(result.coverage.cohortOptouts, 1);
  assert.equal(result.nodes[0].events, 2, "解除日当日と以降の2通は母数に入らない");
});

test("an opt-out with no usable prior record is reported as undecidable instead of as a zero-mail churn", () => {
  const result = run([
    event("same", "2026-03-15"),
    event("none", "2026-04-20"),
  ], [out("same", "2026-03-15"), out("none", "2026-03-01")]);
  assert.equal(result.coverage.undecidableSameDay, 1);
  assert.equal(result.coverage.undecidableNoHistory, 1);
  assert.equal(result.sequence.reduce((sum, item) => sum + item.churned, 0), 0);
});

test("customers whose history starts before opt-out data are excluded, so invisible churn is not counted as retention", () => {
  const result = run([
    event("early", "2025-11-01"), event("early", "2026-02-01"),
    event("late", "2026-02-01"),
  ], [out("x", "2025-12-31")], [], { optoutDataFrom: "2025-12-31" });
  assert.equal(result.coverage.optoutFrom, "2025-12-31");
  assert.equal(result.coverage.excludedEarlyCustomers, 1);
  assert.equal(result.coverage.cohortCustomers, 1);
});

test("hazard divides by the customers who reached that position, and the cumulative share uses the whole cohort", () => {
  const events = [];
  for (let index = 0; index < 10; index++) {
    events.push(event(`c${index}`, "2026-03-01"));
    if (index < 4) events.push(event(`c${index}`, "2026-03-10"));
  }
  // c0 は1通目のあと、c1 は2通目のあとに解除。
  const result = run(events, [out("c0", "2026-03-05"), out("c1", "2026-03-15")]);
  const first = result.sequence[0];
  const second = result.sequence[1];
  assert.equal(first.reached, 10);
  assert.equal(first.churned, 1, "c0 は1通目までしか受け取っていない");
  assert.equal(first.hazard, 1 / 10);
  // c0 は1通目のあとに解除したので、2通目には到達していない（c1〜c3 の3人だけ）。
  assert.equal(second.reached, 3);
  assert.equal(second.churned, 1);
  assert.equal(second.hazard, 1 / 3);
  assert.equal(second.cumulativeShare, 2 / 10);
});

test("labels disambiguate repeated template names by node and name deleted templates by scenario", () => {
  const result = run([
    event("a", "2026-03-01", "同名テンプレ", "node-aaaa1111"),
    event("b", "2026-03-01", "同名テンプレ", "node-bbbb2222"),
    event("c", "2026-03-01", "単独テンプレ", "node-cccc3333"),
    event("d", "2026-03-01", "削除されたテンプレート", "node-dddd4444", "260130_スタートガイドメルマガ"),
  ]);
  const labels = result.nodes.map((item) => item.label).sort();
  assert.deepEqual(labels, [
    "260130_スタートガイドメルマガ／テンプレ削除済 node-ddd",
    "単独テンプレ",
    "同名テンプレ（node-aaa）",
    "同名テンプレ（node-bbb）",
  ]);
});

test("frequency buckets stay inside one sequence position, so survivors are never pooled with newcomers", () => {
  const result = run([
    // 2通目までの間隔が2日の顧客と、20日の顧客。
    event("fast", "2026-03-01"), event("fast", "2026-03-03"), event("fast", "2026-03-25"),
    event("slow", "2026-03-01"), event("slow", "2026-03-21"),
  ], [out("slow", "2026-03-28")], [], { frequencySequences: [2, 3] });
  const second = result.frequency.find((group) => group.sequence === 2);
  assert.deepEqual(second.buckets.map((item) => [item.bucket, item.events, item.churned]),
    [["d0_3", 1, 0], ["d15_30", 1, 1]]);
  const third = result.frequency.find((group) => group.sequence === 3);
  assert.deepEqual(third.buckets.map((item) => [item.bucket, item.events]), [["d15_30", 1]]);
});

test("stratified node tables compare only the same position and drop groups below the volume floor", () => {
  const result = run([
    event("a", "2026-03-01", "一通目用", "n1"), event("a", "2026-03-10", "二通目用", "n2"),
    event("b", "2026-03-01", "一通目用", "n1"),
  ], [], [], { minEvents: 2, nodeSequences: [1, 2] });
  const first = result.nodesBySequence.find((group) => group.sequence === 1);
  const second = result.nodesBySequence.find((group) => group.sequence === 2);
  assert.deepEqual(first.items.map((item) => [item.label, item.events]), [["一通目用", 2]]);
  assert.deepEqual(second.items, [], "1件しかないノードは率を出さずに落とす");
  assert.equal(result.lowVolumeNodes, 1);
});

test("LTV cohorts use one subscription per customer and mark averages that cannot have matured", () => {
  const result = run(
    [event("a", "2026-02-01"), event("b", "2026-02-01")],
    [out("a", "2026-03-01")],
    [
      purchase("a", "2026-01-01", "sub-late", { ltv95: 9999, ltv180: 9999, ltv365: 9999 }),
      purchase("a", "2025-12-01", "sub-early", { ltv95: 100, ltv180: 200, ltv365: 300 }),
      purchase("b", "2025-12-01", "sub-b", { ltv95: 500, ltv180: 600, ltv365: 700 }),
    ],
  );
  const cohort = result.ltvCohorts.find((item) => item.cohortMonth === "2025-12");
  assert.equal(result.ltvCohorts.length, 1, "顧客aの2つの定期は最も早い月の1件に寄せる");
  assert.equal(cohort.withCount, 1);
  assert.equal(cohort.withLtv180, 200, "遅い定期の9999は使わない");
  assert.equal(cohort.withoutLtv180, 600);
  assert.equal(cohort.optoutRate, 0.5);
  assert.equal(cohort.mature180, true, "2025-12末+180日は基準日より前");
  assert.equal(cohort.mature365, false, "2025-12末+365日は基準日より後");
});

test("malformed dates are dropped rather than silently treated as the epoch", () => {
  const result = run(
    [event("a", "2026-03-01")],
    [out("a", "2026/03/05"), out("b", "")],
    [purchase("a", "not-a-date"), purchase("b", "2026-02-01")],
  );
  assert.equal(result.coverage.cohortOptouts, 0, "正規化されていない解除日は使わない");
  assert.deepEqual(result.ltvCohorts.map((item) => item.cohortMonth), ["2026-02"]);
});

test("empty sources produce finite, zero-filled output instead of throwing", () => {
  const result = run([], [], []);
  assert.deepEqual(result.sequence, []);
  assert.deepEqual(result.nodes, []);
  assert.deepEqual(result.ltvCohorts, []);
  assert.equal(result.coverage.cohortCustomers, 0);
  assert.ok(result.notes.length > 0);
});

test("the cohort boundary falls back to the earliest observed opt-out when no extract start is given", () => {
  const events = [event("a", "2026-03-01"), event("a", "2026-03-10")];
  const withoutOption = analyzeOptoutMail(snapshot(events), [out("a", "2026-03-20")], [],
    { minEvents: 1, today: "2026-11-23" }, metadata);
  assert.equal(withoutOption.coverage.optoutFrom, "2026-03-20");
  assert.equal(withoutOption.coverage.excludedEarlyCustomers, 1, "抽出開始日が分からないときは安全側に倒す");
  const empty = analyzeOptoutMail(snapshot([]), [], [], { minEvents: 1, today: "2026-11-23" }, metadata);
  assert.equal(empty.coverage.optoutFrom, null);
});

test("一括処理の日のオプトアウトは分子からもLTVの比較からも外す", () => {
  // 2026-04-08 は実データで892件立っているが、その日の配信は182通しかない。
  // 配信への反応ではないので、残すとその頃のテンプレートが不当に悪く見える。
  const events = [event("a", "2026-04-05"), event("b", "2026-04-05")];
  const optouts = [out("a", "2026-04-08"), out("b", "2026-04-20")];
  const purchases = [purchase("a", "2026-02-01"), purchase("b", "2026-02-01")];

  const kept = run(events, optouts, purchases);
  const dropped = run(events, optouts, purchases, { excludeOptoutDates: ["2026-04-08"] });

  assert.equal(kept.coverage.cohortOptouts, 2);
  assert.equal(kept.coverage.excludedBulkOptouts, 0);
  assert.equal(dropped.coverage.cohortOptouts, 1);
  assert.equal(dropped.coverage.excludedBulkOptouts, 1);
  assert.deepEqual(dropped.coverage.bulkOptoutDates, ["2026-04-08"]);
  // LTVの比較でも解除者として数えない（片方だけ外すと数が合わなくなる）
  const cohort = dropped.ltvCohorts.find((row) => row.cohortMonth === "2026-02");
  assert.equal(cohort.withCount, 1);
  assert.equal(cohort.withoutCount, 1);
  // 除外した件数は注意書きにも出す
  assert.ok(dropped.notes.some((note) => note.includes("2026/04/08") && note.includes("一括処理")));
});

test("オプトアウト側の一致人数を分母つきで出す", () => {
  const events = [event("a", "2026-04-05"), event("b", "2026-04-05")];
  // c は配信履歴に居ない。一致率の分母には入るが分子には入らない。
  const result = run(events, [out("a", "2026-04-20"), out("c", "2026-04-21")]);
  assert.equal(result.coverage.optoutCustomers, 2);
  assert.equal(result.coverage.matchedOptoutCustomers, 1);
});

test("対象のシナリオ種別を注意書きの先頭に出す", () => {
  const step = run([event("a", "2026-04-05")], [], [], { scenarioKind: "step" });
  assert.ok(step.notes[0].includes("ステップ配信だけ"));
  const blast = run([event("a", "2026-04-05")], [], [], { scenarioKind: "blast" });
  assert.ok(blast.notes[0].includes("一斉配信だけ"));
});

test("シナリオ一覧と一斉配信の表はそのまま渡る", () => {
  const scenarios = [{
    scenarioName: "一斉", kind: "blast", deliveries: 2, customers: 2, perCustomer: 1,
    nodes: 1, firstDate: "2026-05-31", lastDate: "2026-06-01", spanDays: 2,
  }];
  const result = analyzeOptoutMail(snapshot([event("a", "2026-04-05")]), [], [],
    { minEvents: 1, today: "2026-11-23", optoutDataFrom: "2026-01-01" },
    { ...metadata, scenarios, blasts: [] });
  assert.deepEqual(result.scenarios, scenarios);
  assert.deepEqual(result.blasts, []);
});

test("網羅率は集計側にもあるシナリオだけで出す（100%を超えさせない）", () => {
  // 実データで 307,565/218,684=140.5% と出て「まだ揃っていません」と矛盾した表示になっていた。
  // 一斉配信(me&re)や停止済みシナリオは集計タブに載っていないため。
  const events = [
    event("a", "2026-03-01", "T1", "n1", "集計にある"),
    event("b", "2026-03-01", "T1", "n1", "集計にある"),
    ...Array.from({ length: 50 }, (_, i) => event(`x${i}`, "2026-03-02", "T9", "n9", "集計に無い一斉配信")),
  ];
  const aggregate = [
    { deliveryDate: "2026-03-01", scenarioName: "集計にある", templateName: "T1", deliveryCount: 4 },
  ];
  const coverage = coverageAgainstAggregate(snapshot(events), aggregate, (v) => v);
  assert.equal(coverage.aggregateDeliveries, 4);
  assert.equal(coverage.coverageRatio, 0.5);          // 2/4。52/4 にしない
  assert.deepEqual(coverage.scenariosNotInAggregate, [{ scenarioName: "集計に無い一斉配信", deliveries: 50 }]);
});

test("不足はシナリオ単位の差で出す（テンプレ名で突き合わせない）", () => {
  // MAでテンプレートが削除されると個票側の名前が化けるため、名前照合だと
  // 取り込み済みでも「丸ごと不足」と誤検知する（実データで 17,762通あるのに 19,458通不足と出た）。
  const events = [
    event("a", "2026-03-01", "削除されたテンプレート", "n1", "S"),
    event("b", "2026-03-01", "削除されたテンプレート", "n1", "S"),
    event("c", "2026-03-01", "削除されたテンプレート", "n1", "S"),
  ];
  const aggregate = [{ deliveryDate: "2026-03-01", scenarioName: "S", templateName: "元の名前", deliveryCount: 5 }];
  const coverage = coverageAgainstAggregate(snapshot(events), aggregate, (v) => v);
  assert.deepEqual(coverage.missingScenarios, [{ scenarioName: "S", deliveries: 5, missingDeliveries: 2 }]);
});

test("集計側のほうが少ないシナリオを不足に数えない", () => {
  const events = Array.from({ length: 9 }, (_, i) => event(`c${i}`, "2026-03-01", "T", "n", "S"));
  const aggregate = [{ deliveryDate: "2026-03-01", scenarioName: "S", templateName: "T", deliveryCount: 5 }];
  const coverage = coverageAgainstAggregate(snapshot(events), aggregate, (v) => v);
  assert.deepEqual(coverage.missingScenarios, []);
  assert.equal(coverage.coverageRatio, 9 / 5);  // 比率は隠さず出す（分母の抽出条件が違う合図）
});

test("month cohorts split customers by the month of their first delivery", () => {
  // 1月に配信が始まった2人と、2月に始まった1人。コホートは初回配信の月で決まる。
  const result = run([
    event("a", "2026-01-05"), event("a", "2026-01-20"), event("a", "2026-02-10"),
    event("b", "2026-01-06"),
    event("c", "2026-02-03"), event("c", "2026-02-18"),
  ], [out("a", "2026-02-01"), out("c", "2026-03-01")]);
  const months = result.monthCohorts.map((cohort) => cohort.cohortMonth);
  assert.deepEqual(months, ["2026-01", "2026-02"]);

  const january = result.monthCohorts[0];
  assert.equal(january.customers, 2);
  assert.equal(january.optouts, 1);
  assert.equal(january.optoutRate, 0.5);
  // a は解除推定日より前に2通受けているので「2通目の直後に解除」。
  assert.equal(january.sequence.find((item) => item.sequence === 2).churned, 1);
  assert.equal(january.sequence.find((item) => item.sequence === 2).reached, 1);
  // b は解除していないが、1通目の母数には入る。
  assert.equal(january.sequence.find((item) => item.sequence === 1).reached, 2);
  assert.equal(january.sequence.find((item) => item.sequence === 1).churned, 0);
  assert.equal(january.medianDaysToOptout, 27);

  const february = result.monthCohorts[1];
  assert.equal(february.customers, 1);
  assert.equal(february.optouts, 1);
  // a の2月の配信は1月コホートに属するので、2月の母数には入らない。
  assert.equal(february.sequence.find((item) => item.sequence === 1).reached, 1);
});

test("a cohort's month totals match the overall cohort figures", () => {
  // 月に割り振っても人が増減しないこと。分母がずれると率が全部狂う。
  const result = run([
    event("a", "2026-01-05"), event("b", "2026-02-06"), event("c", "2026-03-07"), event("d", "2026-03-08"),
  ], [out("b", "2026-03-01"), out("d", "2026-04-01")]);
  const customers = result.monthCohorts.reduce((sum, cohort) => sum + cohort.customers, 0);
  const optouts = result.monthCohorts.reduce((sum, cohort) => sum + cohort.optouts, 0);
  assert.equal(customers, result.coverage.cohortCustomers);
  assert.equal(optouts, result.coverage.cohortOptouts);
});

test("an opt-out estimated on the first delivery day is counted but kept out of the sequence", () => {
  // 同日は前後が分からない。人数には数え、通目には入れない。
  const result = run([event("a", "2026-02-10"), event("b", "2026-02-11")], [out("a", "2026-02-10")]);
  const february = result.monthCohorts[0];
  assert.equal(february.optouts, 1);
  assert.equal(february.sameDayOptouts, 1);
  assert.equal(february.sequence.find((item) => item.sequence === 1).churned, 0);
  assert.equal(february.medianDaysToOptout, 0);
});

test("observedDays measures from the end of the cohort month to the analysis date", () => {
  const result = run([event("a", "2026-10-05")], [], [], { today: "2026-11-23" });
  // 2026-10-31 から 2026-11-23 までで23日。未成熟かどうかを画面で判断するのに使う。
  assert.equal(result.monthCohorts[0].observedDays, 23);
});

test("summing each month's sequence reproduces the overall sequence", () => {
  // 画面は月コホートを足し合わせて「合算ハザード」を出す。足した結果が全体と
  // 一致しない形にすると、同じ画面に違う分母の率が並ぶ。
  const result = run([
    event("a", "2026-01-05"), event("a", "2026-01-12"), event("a", "2026-01-19"),
    event("b", "2026-01-06"), event("b", "2026-02-06"),
    event("c", "2026-02-03"), event("c", "2026-02-18"), event("c", "2026-03-02"),
    event("d", "2026-03-07"),
  ], [out("a", "2026-01-20"), out("c", "2026-03-10")]);
  const reached = new Map();
  const churned = new Map();
  for (const cohort of result.monthCohorts) {
    for (const bucket of cohort.sequence) {
      reached.set(bucket.sequence, (reached.get(bucket.sequence) ?? 0) + bucket.reached);
      churned.set(bucket.sequence, (churned.get(bucket.sequence) ?? 0) + bucket.churned);
    }
  }
  for (const bucket of result.sequence) {
    assert.equal(reached.get(bucket.sequence) ?? 0, bucket.reached, `${bucket.sequence}通目の到達`);
    assert.equal(churned.get(bucket.sequence) ?? 0, bucket.churned, `${bucket.sequence}通目の解除`);
  }
  assert.equal([...result.monthCohorts].reduce((sum, c) => sum + c.sameDayOptouts, 0), result.coverage.undecidableSameDay);
});
