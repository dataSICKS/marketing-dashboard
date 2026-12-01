import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FLOW_NODES, BRANCH_CHOICES, RESULT_TYPES, routeDays, flowMetrics,
  SCENARIO_NORMAL, SCENARIO_AMAGIFT,
} from "./liny-scenario-flow.ts";

const start = (friendId, scenarioName, startedAt) => ({ friendId, scenarioName, startedAt });
const access = (friendId, identifier, accessedAt) => ({ friendId, identifier, accessedAt });

test("図の工程はFigmaのフロー図と同じ構造になっている", () => {
  // 通常経路は Day 0/2/4/7/11/15/18/20/22/24/25
  assert.deepEqual(routeDays("normal"), [0, 2, 4, 7, 11, 15, 18, 20, 22, 24, 25]);
  // アマギフ経路は分岐のDay(2/7/20)が無い
  assert.deepEqual(routeDays("amagift"), [0, 4, 11, 15, 18, 22, 24, 25]);
});

test("分岐のある工程は4本に割れる。全員向けは1本", () => {
  const d2 = FLOW_NODES.filter((n) => n.route === "normal" && n.day === 2);
  assert.equal(d2.length, 4);
  assert.deepEqual(d2.map((n) => n.choice), [...BRANCH_CHOICES.q1]);
  assert.equal(FLOW_NODES.filter((n) => n.route === "normal" && n.day === 4).length, 1);
  assert.equal(FLOW_NODES.filter((n) => n.route === "normal" && n.day === 7)[0].branch, "q2");
  assert.equal(FLOW_NODES.filter((n) => n.route === "normal" && n.day === 20)[0].branch, "q3");
});

test("Day0は診断結果タイプの名前で見せる", () => {
  const d0 = FLOW_NODES.filter((n) => n.route === "normal" && n.day === 0);
  assert.deepEqual(d0.map((n) => n.label), [...RESULT_TYPES]);
  assert.equal(d0[0].branch, "q1");   // 分岐の根拠はQ1
});

test("アマギフ経路のDay0だけ内容が違う", () => {
  const node = FLOW_NODES.find((n) => n.id === "amagift-d0");
  assert.equal(node.label, "あいさつ・アマギフ受取");
  assert.equal(node.branch, "all");
});

test("配信数はシナリオ開始からN日が経過した人だけ数える", () => {
  const starts = [
    start(1, SCENARIO_NORMAL, "2026-11-24T00:00:00Z"),   // 7日経過
    start(2, SCENARIO_NORMAL, "2026-11-30T00:00:00Z"),   // 1日しか経っていない
  ];
  const rows = flowMetrics({
    starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {},
    asOf: "2026-12-01T00:00:00Z",
  });
  const d4 = rows.find((r) => r.id === "normal-d4");
  assert.equal(d4.reached, 1);
  assert.equal(d4.pending, 1);        // まだ伸びる
  const d0 = rows.find((r) => r.id === "normal-d0-q1-1");
  assert.equal(d0.pending, 0);        // Day0は全員到達済み
  const d11 = rows.find((r) => r.id === "normal-d11");
  assert.equal(d11.reached, 0);
  assert.equal(d11.pending, 2);
});

test("分岐の工程はその選択肢を選んだ人だけが分母になる", () => {
  const starts = [1, 2, 3].map((i) => start(i, SCENARIO_NORMAL, "2026-11-01T00:00:00Z"));
  const choices = [
    { friendId: 1, q1: "磨き残し対策" },
    { friendId: 2, q1: "磨き残し対策" },
    { friendId: 3, q1: "ラクに続ける歯磨き" },
  ];
  const rows = flowMetrics({
    starts, choices, accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z",
  });
  assert.equal(rows.find((r) => r.id === "normal-d2-q1-1").reached, 2);
  assert.equal(rows.find((r) => r.id === "normal-d2-q1-3").reached, 1);
  assert.equal(rows.find((r) => r.id === "normal-d2-q1-2").reached, 0);
  assert.equal(rows.find((r) => r.id === "normal-d4").reached, 3);  // 全員向けは分岐しない
});

test("経路が違う人は混ざらない", () => {
  const starts = [start(1, SCENARIO_NORMAL, "2026-11-01T00:00:00Z"),
                  start(2, SCENARIO_AMAGIFT, "2026-11-01T00:00:00Z")];
  const rows = flowMetrics({ starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z" });
  assert.equal(rows.find((r) => r.id === "normal-d4").reached, 1);
  assert.equal(rows.find((r) => r.id === "amagift-d4").reached, 1);
});

test("同じシナリオに入り直しても最初の開始を使う", () => {
  const starts = [start(1, SCENARIO_NORMAL, "2026-11-25T00:00:00Z"),
                  start(1, SCENARIO_NORMAL, "2026-11-01T00:00:00Z")];
  const rows = flowMetrics({ starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z" });
  assert.equal(rows.find((r) => r.id === "normal-d25").reached, 1);
});

test("クリック数とCV数を識別子で突き合わせる", () => {
  const starts = [1, 2, 3, 4].map((i) => start(i, SCENARIO_NORMAL, "2026-11-01T00:00:00Z"));
  const accesses = [
    access(1, "kisekino_haburashi_LINE_D_all_q1", "2026-11-12T00:00:00Z"),
    access(1, "kisekino_haburashi_LINE_D_all_q1", "2026-11-13T00:00:00Z"),  // 同じ人が2回
    access(2, "kisekino_haburashi_LINE_D_all_q1", "2026-11-12T00:00:00Z"),
    access(3, "別の識別子", "2026-11-12T00:00:00Z"),
  ];
  const rows = flowMetrics({
    starts, choices: [], accesses,
    cvByIdentifier: { "kisekino_haburashi_LINE_D_all_q1": 1 },
    identifiers: { "normal-d11": ["kisekino_haburashi_LINE_D_all_q1"] },
    asOf: "2026-12-01T00:00:00Z",
  });
  const d11 = rows.find((r) => r.id === "normal-d11");
  assert.equal(d11.measured, true);
  assert.equal(d11.reached, 4);
  assert.equal(d11.clicks, 3);          // 延べ
  assert.equal(d11.clickFriends, 2);    // 実人数
  assert.equal(d11.cv, 1);
  assert.equal(d11.clickRate, 3 / 4);
  assert.equal(d11.cvr, 1 / 3);         // CV / クリック
  assert.equal(d11.cvrOnReach, 1 / 4);  // CV / 配信数
});

test("識別子が無い工程は『0件』ではなく『未計測』にする", () => {
  // 計測URLとして登録していないURLはログに出ない。クリックがあっても0に見える。
  const starts = [start(1, SCENARIO_NORMAL, "2026-11-01T00:00:00Z")];
  const rows = flowMetrics({ starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z" });
  const node = rows.find((r) => r.id === "normal-d15");
  assert.equal(node.measured, false);
  assert.equal(node.clicks, 0);
  assert.deepEqual(node.identifiers, []);
});

test("1つの工程に識別子を複数ぶら下げられる", () => {
  const starts = [start(1, SCENARIO_NORMAL, "2026-11-01T00:00:00Z")];
  const rows = flowMetrics({
    starts, choices: [],
    accesses: [access(1, "a", "2026-11-05T00:00:00Z"), access(1, "b", "2026-11-06T00:00:00Z")],
    cvByIdentifier: { a: 2, b: 3 },
    identifiers: { "normal-d4": ["a", "b"] },
    asOf: "2026-12-01T00:00:00Z",
  });
  const d4 = rows.find((r) => r.id === "normal-d4");
  assert.equal(d4.clicks, 2);
  assert.equal(d4.cv, 5);
});

test("分母が0なら率はnullにする（0%と出さない）", () => {
  const rows = flowMetrics({ starts: [], choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z" });
  const node = rows.find((r) => r.id === "normal-d4");
  assert.equal(node.reached, 0);
  assert.equal(node.clickRate, null);
  assert.equal(node.cvr, null);
  assert.equal(node.cvrOnReach, null);
});

test("識別子の無いアクセス行は無視する", () => {
  const starts = [start(1, SCENARIO_NORMAL, "2026-11-01T00:00:00Z")];
  const rows = flowMetrics({
    starts, choices: [], accesses: [access(1, null, "2026-11-05T00:00:00Z")],
    cvByIdentifier: {}, identifiers: { "normal-d4": ["a"] }, asOf: "2026-12-01T00:00:00Z",
  });
  assert.equal(rows.find((r) => r.id === "normal-d4").clicks, 0);
});
