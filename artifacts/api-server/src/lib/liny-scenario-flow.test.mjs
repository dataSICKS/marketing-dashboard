import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FLOW_NODES, BRANCH_CHOICES, RESULT_TYPES, routeDays, flowMetrics,
  SCENARIO_V3, SCENARIO_OLDQR, SCENARIO_NEWQR,
  SCENARIO_OLDQR_BEFORE_RENAME, SCENARIO_NEWQR_BEFORE_RENAME,
  unknownScenarioNames, deriveIdentifiers, routeSummaries, routeTotals,
  isIsoDate, jstDateFromIso, isDateInRange, effectiveAsOfForRange,
} from "./liny-scenario-flow.ts";

const start = (friendId, scenarioName, startedAt) => ({ friendId, scenarioName, startedAt });
const stop = (friendId, scenarioName, stoppedAt) => ({ friendId, scenarioName, stoppedAt });
const access = (friendId, identifier, accessedAt) => ({ friendId, identifier, accessedAt });

test("図の工程はFigmaのフロー図と同じ構造になっている", () => {
  // V3・旧QRは Day 0/1/2/4/7/11/15/18/20/22/24/25（Day1は未回答者への引き上げ）
  assert.deepEqual(routeDays("v3"), [0, 1, 2, 4, 7, 11, 15, 18, 20, 22, 24, 25]);
  // 新QR/アマギフは診断に入らないので分岐のDay(2/7/20)もDay1も無い
  assert.deepEqual(routeDays("newqr"), [0, 4, 11, 15, 18, 22, 24, 25]);
});

test("分岐のある工程は4本に割れる。全員向けは1本", () => {
  const d2 = FLOW_NODES.filter((n) => n.route === "v3" && n.day === 2);
  assert.equal(d2.length, 4);
  assert.deepEqual(d2.map((n) => n.choice), [...BRANCH_CHOICES.q1]);
  assert.equal(FLOW_NODES.filter((n) => n.route === "v3" && n.day === 4).length, 1);
  assert.equal(FLOW_NODES.filter((n) => n.route === "v3" && n.day === 7)[0].branch, "q2");
  assert.equal(FLOW_NODES.filter((n) => n.route === "v3" && n.day === 20)[0].branch, "q3");
});

test("Day0は診断結果タイプの名前で見せる", () => {
  const d0 = FLOW_NODES.filter((n) => n.route === "v3" && n.day === 0);
  assert.deepEqual(d0.map((n) => n.label), [...RESULT_TYPES]);
  assert.equal(d0[0].branch, "q1");   // 分岐の根拠はQ1
});

test("新QR/アマギフのDay0だけ内容が違う", () => {
  const node = FLOW_NODES.find((n) => n.id === "newqr-d0");
  assert.equal(node.label, "あいさつ・アマギフ受取");
  assert.equal(node.branch, "all");
});

test("配信数はシナリオ開始からN日が経過した人だけ数える", () => {
  const starts = [
    start(1, SCENARIO_V3, "2026-11-24T00:00:00Z"),   // 7日経過
    start(2, SCENARIO_V3, "2026-11-30T00:00:00Z"),   // 1日しか経っていない
  ];
  const rows = flowMetrics({
    starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {},
    asOf: "2026-12-01T00:00:00Z",
  });
  const d4 = rows.find((r) => r.id === "v3-d4");
  assert.equal(d4.reached, 1);
  assert.equal(d4.pending, 1);        // まだ伸びる
  const d0 = rows.find((r) => r.id === "v3-d0-q1-1");
  assert.equal(d0.pending, 0);        // Day0は全員到達済み
  const d11 = rows.find((r) => r.id === "v3-d11");
  assert.equal(d11.reached, 0);
  assert.equal(d11.pending, 2);
});

test("分岐の工程はその選択肢を選んだ人だけが分母になる", () => {
  const starts = [1, 2, 3].map((i) => start(i, SCENARIO_V3, "2026-11-01T00:00:00Z"));
  const choices = [
    { friendId: 1, q1: "磨き残し対策" },
    { friendId: 2, q1: "磨き残し対策" },
    { friendId: 3, q1: "ラクに続ける歯磨き" },
  ];
  const rows = flowMetrics({
    starts, choices, accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z",
  });
  assert.equal(rows.find((r) => r.id === "v3-d2-q1-1").reached, 2);
  assert.equal(rows.find((r) => r.id === "v3-d2-q1-3").reached, 1);
  assert.equal(rows.find((r) => r.id === "v3-d2-q1-2").reached, 0);
  assert.equal(rows.find((r) => r.id === "v3-d4").reached, 3);  // 全員向けは分岐しない
});

test("Day1の引き上げ配信は診断に答えなかった人だけが分母になる", () => {
  const starts = [1, 2, 3].map((i) => start(i, SCENARIO_V3, "2026-11-01T00:00:00Z"));
  const choices = [
    { friendId: 1, q1: "磨き残し対策" },
    { friendId: 2, q1: "ラクに続ける歯磨き" },
    // friendId 3 は診断に答えていない
  ];
  const rows = flowMetrics({
    starts, choices, accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z",
  });
  const d1 = rows.find((r) => r.id === "v3-d1");
  assert.equal(d1.unanswered, true);
  assert.equal(d1.reached, 1);                                      // 未回答の1人だけ
  assert.equal(rows.find((r) => r.id === "v3-d4").reached, 3);  // 全員向けは減らない
  assert.equal(rows.find((r) => r.id === "oldqr-d1").unanswered, true);
  assert.equal(rows.find((r) => r.id === "newqr-d1"), undefined); // 診断に入らない経路には無い
});

test("その日が来る前に停止した人は配信数から外す", () => {
  const starts = [1, 2, 3].map((i) => start(i, SCENARIO_V3, "2026-11-01T00:00:00Z"));
  const stops = [
    stop(1, SCENARIO_V3, "2026-11-02T00:00:00Z"),   // 1日後 → Day2より前に離脱
    stop(2, SCENARIO_V3, "2026-11-10T00:00:00Z"),   // 9日後 → Day4は受けている
  ];
  const rows = flowMetrics({
    starts, stops, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {},
    asOf: "2026-12-01T00:00:00Z",
  });
  const d4 = rows.find((r) => r.id === "v3-d4");
  assert.equal(d4.reached, 2);   // 1日後に止めた人だけ外れる
  assert.equal(d4.left, 1);
  const d11 = rows.find((r) => r.id === "v3-d11");
  assert.equal(d11.reached, 1);  // 9日後に止めた人もDay11は受けていない
  assert.equal(d11.left, 2);
  const d0 = rows.find((r) => r.id === "v3-d0-q1-1");
  assert.equal(d0.left, 0);      // Day0は全員が受けている
});

test("開始より前の停止は前の周回のものとして無視する", () => {
  const starts = [start(1, SCENARIO_V3, "2026-11-10T00:00:00Z")];
  const stops = [stop(1, SCENARIO_V3, "2026-11-01T00:00:00Z")];  // 開始より前
  const rows = flowMetrics({
    starts, stops, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {},
    asOf: "2026-12-01T00:00:00Z",
  });
  assert.equal(rows.find((r) => r.id === "v3-d11").reached, 1);
  assert.equal(rows.find((r) => r.id === "v3-d11").left, 0);
});

test("停止とブロックの両方があるときは早い方で抜けたとみなす", () => {
  const starts = [start(1, SCENARIO_V3, "2026-11-01T00:00:00Z")];
  const stops = [stop(1, SCENARIO_V3, "2026-11-20T00:00:00Z")];   // 19日後
  const blocks = [blk(1, "2026-11-06T00:00:00Z")];                // 5日後（こちらが早い）
  const rows = flowMetrics({
    starts, stops, blocks, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {},
    asOf: "2026-12-01T00:00:00Z",
  });
  assert.equal(rows.find((r) => r.id === "v3-d4").reached, 1);     // 5日後なのでDay4は受けている
  assert.equal(rows.find((r) => r.id === "v3-d11").reached, 0);    // Day11の前に抜けた
  assert.equal(rows.find((r) => r.id === "v3-d11").left, 1);
});

test("シナリオ別サマリーは延べ通数で合計する", () => {
  const starts = [1, 2].map((i) => start(i, SCENARIO_V3, "2026-11-01T00:00:00Z"));
  const choices = [{ friendId: 1, q1: "磨き残し対策" }];   // 2人目は未回答
  const rows = flowMetrics({
    starts, choices, accesses: [], identifiers: { "v3-d4": ["a"], "v3-d11": ["b"] },
    clicksByIdentifier: { a: 30, b: 10 }, cvByIdentifier: { a: 3, b: 1 },
    asOf: "2026-12-01T00:00:00Z",
  });
  const v3 = routeTotals(rows).find((t) => t.route === "v3");
  // 全員向け8工程×2人 ＋ 分岐4工程×回答者1人 ＋ Day1は未回答の1人
  const byHand = rows.filter((r) => r.route === "v3").reduce((sum, r) => sum + r.reached, 0);
  assert.equal(v3.delivered, byHand);
  assert.ok(v3.delivered > 2);              // 人数ではなく延べ
  assert.equal(v3.clicks, 40);
  assert.equal(v3.cv, 4);
  assert.equal(v3.cvr, 4 / 40);
  assert.equal(v3.cvrOnDelivered, 4 / byHand);
  assert.equal(v3.measured, true);
  // 識別子を持たない経路は測れていない
  assert.equal(routeTotals(rows).find((t) => t.route === "oldqr").measured, false);
});

test("シナリオ別サマリーは経路をまたいで混ざらない", () => {
  const starts = [
    start(1, SCENARIO_V3, "2026-11-01T00:00:00Z"),
    start(2, SCENARIO_OLDQR, "2026-11-01T00:00:00Z"),
  ];
  const rows = flowMetrics({
    starts, choices: [], accesses: [],
    identifiers: { "v3-d4": ["a"], "oldqr-d4": ["b"] },
    clicksByIdentifier: { a: 5, b: 7 }, cvByIdentifier: { a: 1, b: 2 },
    asOf: "2026-12-01T00:00:00Z",
  });
  const totals = routeTotals(rows);
  assert.equal(totals.find((t) => t.route === "v3").clicks, 5);
  assert.equal(totals.find((t) => t.route === "oldqr").clicks, 7);
  assert.equal(totals.find((t) => t.route === "v3").cv, 1);
  assert.equal(totals.find((t) => t.route === "oldqr").cv, 2);
});

test("経路が違う人は混ざらない", () => {
  const starts = [start(1, SCENARIO_V3, "2026-11-01T00:00:00Z"),
                  start(2, SCENARIO_NEWQR, "2026-11-01T00:00:00Z")];
  const rows = flowMetrics({ starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z" });
  assert.equal(rows.find((r) => r.id === "v3-d4").reached, 1);
  assert.equal(rows.find((r) => r.id === "newqr-d4").reached, 1);
});

test("同じシナリオに入り直しても最初の開始を使う", () => {
  const starts = [start(1, SCENARIO_V3, "2026-11-25T00:00:00Z"),
                  start(1, SCENARIO_V3, "2026-11-01T00:00:00Z")];
  const rows = flowMetrics({ starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z" });
  assert.equal(rows.find((r) => r.id === "v3-d25").reached, 1);
});

test("クリック数とCV数を識別子で突き合わせる", () => {
  const starts = [1, 2, 3, 4].map((i) => start(i, SCENARIO_V3, "2026-11-01T00:00:00Z"));
  const accesses = [
    access(1, "kisekino_haburashi_LINE_D_all_q1", "2026-11-12T00:00:00Z"),
    access(1, "kisekino_haburashi_LINE_D_all_q1", "2026-11-13T00:00:00Z"),  // 同じ人が2回
    access(2, "kisekino_haburashi_LINE_D_all_q1", "2026-11-12T00:00:00Z"),
    access(3, "別の識別子", "2026-11-12T00:00:00Z"),
  ];
  const rows = flowMetrics({
    starts, choices: [], accesses,
    cvByIdentifier: { "kisekino_haburashi_LINE_D_all_q1": 1 },
    identifiers: { "v3-d11": ["kisekino_haburashi_LINE_D_all_q1"] },
    asOf: "2026-12-01T00:00:00Z",
  });
  const d11 = rows.find((r) => r.id === "v3-d11");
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
  const starts = [start(1, SCENARIO_V3, "2026-11-01T00:00:00Z")];
  const rows = flowMetrics({ starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z" });
  const node = rows.find((r) => r.id === "v3-d15");
  assert.equal(node.measured, false);
  assert.equal(node.clicks, 0);
  assert.deepEqual(node.identifiers, []);
});

test("1つの工程に識別子を複数ぶら下げられる", () => {
  const starts = [start(1, SCENARIO_V3, "2026-11-01T00:00:00Z")];
  const rows = flowMetrics({
    starts, choices: [],
    accesses: [access(1, "a", "2026-11-05T00:00:00Z"), access(1, "b", "2026-11-06T00:00:00Z")],
    cvByIdentifier: { a: 2, b: 3 },
    identifiers: { "v3-d4": ["a", "b"] },
    asOf: "2026-12-01T00:00:00Z",
  });
  const d4 = rows.find((r) => r.id === "v3-d4");
  assert.equal(d4.clicks, 2);
  assert.equal(d4.cv, 5);
});

test("分母が0なら率はnullにする（0%と出さない）", () => {
  const rows = flowMetrics({ starts: [], choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z" });
  const node = rows.find((r) => r.id === "v3-d4");
  assert.equal(node.reached, 0);
  assert.equal(node.clickRate, null);
  assert.equal(node.cvr, null);
  assert.equal(node.cvrOnReach, null);
});

test("識別子の無いアクセス行は無視する", () => {
  const starts = [start(1, SCENARIO_V3, "2026-11-01T00:00:00Z")];
  const rows = flowMetrics({
    starts, choices: [], accesses: [access(1, null, "2026-11-05T00:00:00Z")],
    cvByIdentifier: {}, identifiers: { "v3-d4": ["a"] }, asOf: "2026-12-01T00:00:00Z",
  });
  assert.equal(rows.find((r) => r.id === "v3-d4").clicks, 0);
});

// --- 配信URLマスタからの自動導出（実データの27本で検算） ---
const REAL_PACKS = [
  ["0d_result_磨き残し対策_shindan", "..._0d_result_1"],
  ["0d_result_歯茎ケア_shindan", "..._0d_result_2"],
  ["0d_result_ラクしたい_shindan", "..._0d_result_3"],
  ["0d_result_しっかり派_shindan", "..._0d_result_4"],
  ["2d_q1_磨き残し対策_shindan", "..._2d_q1_1"],
  ["2d_q1_歯茎ケア_shindan", "..._2d_q1_2"],
  ["2d_q1_ラクしたい_shindan", "..._2d_q1_3"],
  ["2d_q1_しっかり派_shindan", "..._2d_q1_4"],
  ["2d_q1_リッチメニュー_shindan", "..._2d_q1_rm"],
  ["4d_all_選ばれる理由_shindan", "..._4d_all"],
  ["7d_q2_力入りすぎ_shindan", "..._7d_q2_1"],
  ["7d_q2_丁寧不安_shindan", "..._7d_q2_2"],
  ["7d_q2_ラクしたい_shindan", "..._7d_q2_3"],
  ["7d_q2_特になし_shindan", "..._7d_q2_4"],
  ["11d_all_定期便紹介_shindan", "..._11d_all"],
  ["11d_all_リッチメニュー_shindan", "..._11d_all_rm"],
  ["15d_all_定期便FAQ_shindan", "..._15d_all"],
  ["18d_all_定期訴求_shindan", "..._18d_all"],
  ["18d_all_リッチメニュー_shindan", "..._18d_all_rm"],
  ["20d_q3_交換時期忘れ_shindan", "..._20d_q3_1"],
  ["20d_q3_交換サイン_shindan", "..._20d_q3_2"],
  ["20d_q3_毛先広がり_shindan", "..._20d_q3_3"],
  ["20d_q3_同じ歯ブラシ_shindan", "..._20d_q3_4"],
  ["22d_all_定期訴求_shindan", "..._22d_all"],
  ["24d_all_UGC＆定期訴求_shindan", "..._24d_all"],
  ["25d_all_定期引き上げラスト_shindan", "..._25d_all"],
  ["25d_all_リッチメニュー_shindan", "..._25d_all_rm"],
].map(([messagePack, identifier]) => ({ identifier, messagePack, route: "旧QR" }));

// 同じパック名のまま、経路ごとに別の識別子が発行されている（識別子の `_v3_` / `_new_`）
const V3_PACKS = REAL_PACKS.map((row) => ({
  ...row, route: "V3", identifier: row.identifier.replace("..._", "..._v3_"),
}));
const NEWQR_PACKS = REAL_PACKS
  .filter((row) => /^\d+d_all_/.test(row.messagePack))
  .map((row) => ({ ...row, route: "新QR（アマギフ）", identifier: row.identifier.replace("..._", "..._new_") }));

test("実データの27本すべてが工程かリッチメニューに割り当たる", () => {
  const { byNode, richMenu, unmatched } = deriveIdentifiers(REAL_PACKS);
  assert.deepEqual(unmatched, []);
  assert.equal(richMenu.length, 4);                       // 2d / 11d / 18d / 25d
  assert.deepEqual(richMenu.map((r) => r.day), [2, 11, 18, 25]);
  assert.ok(richMenu.every((r) => r.route === "oldqr"));
  const assigned = Object.values(byNode).flat();
  // 23本の配信URL。経路名が「旧QR」なので旧QRにだけ入る（延べも23）
  assert.equal(new Set(assigned).size, 23);
  assert.equal(assigned.length, 23);
  assert.ok(Object.keys(byNode).every((id) => id.startsWith("oldqr-")));
});

test("パック名が同じでも経路名が違えば別の経路に入る（重複して数えない）", () => {
  const { byNode } = deriveIdentifiers([...REAL_PACKS, ...V3_PACKS, ...NEWQR_PACKS]);
  // Day11は3経路すべてにあるが、識別子は経路ごとに別物
  assert.deepEqual(byNode["oldqr-d11"], ["..._11d_all"]);
  assert.deepEqual(byNode["v3-d11"], ["..._v3_11d_all"]);
  assert.deepEqual(byNode["newqr-d11"], ["..._new_11d_all"]);
  // 同じ識別子が2つ以上の経路に入っていない
  const all = Object.values(byNode).flat();
  assert.equal(all.length, new Set(all).size);
});

test("経路名が対応表に無いURLは未割り当てに出す", () => {
  const { byNode, unmatched } = deriveIdentifiers([
    { identifier: "w", messagePack: "11d_all_定期便紹介_shindan", route: "ブランドサイト" },
    { identifier: "v", messagePack: "11d_all_定期便紹介_shindan", route: null },
  ]);
  assert.deepEqual(byNode, {});
  assert.deepEqual(unmatched, ["w", "v"]);
});

test("2026-12-05のリネーム前後を同じ経路にまとめる", () => {
  // systemログはイベント時点の名前で残るので、1人の進行が新旧2つの名前にまたがる
  const starts = [
    start(1, SCENARIO_OLDQR_BEFORE_RENAME, "2026-11-24T05:00:00Z"),
    start(1, SCENARIO_OLDQR, "2026-12-06T05:00:00Z"),
    start(2, SCENARIO_NEWQR_BEFORE_RENAME, "2026-11-24T05:00:00Z"),
    start(3, "利用なし_子どもなし", "2026-11-24T05:00:00Z"),
  ];
  const summaries = routeSummaries(starts, []);
  // 旧名と新名で2回 started しても1人
  assert.equal(summaries.find((s) => s.route === "oldqr").started, 1);
  assert.equal(summaries.find((s) => s.route === "newqr").started, 1);
  assert.equal(summaries.find((s) => s.route === "v3").started, 0);

  const metrics = flowMetrics({
    starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {},
    asOf: "2026-11-30T00:00:00Z",
  });
  // 旧名の開始日時で数える（リネーム後の行に寄せ直さない）
  assert.equal(metrics.find((m) => m.id === "oldqr-d4").reached, 1);
  assert.equal(metrics.find((m) => m.id === "newqr-d4").reached, 1);
});

test("対応表に無いSICKS提案用シナリオは拾って知らせる", () => {
  const names = ["SICKS提案用（V3）", "SICKS提案用（仮）", "利用なし_子どもなし", "SICKS提案用（仮）"];
  assert.deepEqual(unknownScenarioNames(names), ["SICKS提案用（仮）"]);
  assert.deepEqual(unknownScenarioNames([SCENARIO_V3, SCENARIO_OLDQR, SCENARIO_NEWQR]), []);
});

test("q3は識別子の番号順と選択肢の並びが一致しない。contentで引けていること", () => {
  // _1=交換時期忘れ=「覚えてない」(4番目)、_3=毛先広がり=「毛先が開いて」(3番目)
  const { byNode } = deriveIdentifiers(REAL_PACKS);
  assert.deepEqual(byNode["oldqr-d20-q3-4"], ["..._20d_q3_1"]);  // 覚えてない
  assert.deepEqual(byNode["oldqr-d20-q3-1"], ["..._20d_q3_2"]);  // 1ヶ月 = 交換サイン
  assert.deepEqual(byNode["oldqr-d20-q3-3"], ["..._20d_q3_3"]);  // 毛先が開いて
  assert.deepEqual(byNode["oldqr-d20-q3-2"], ["..._20d_q3_4"]);  // 2〜3ヶ月 = 同じ歯ブラシ
});

test("Day0の診断結果はQ1の対応表で引く", () => {
  const { byNode } = deriveIdentifiers(REAL_PACKS);
  assert.deepEqual(byNode["oldqr-d0-q1-1"], ["..._0d_result_1"]);  // 磨き残し対策
  assert.deepEqual(byNode["oldqr-d0-q1-2"], ["..._0d_result_2"]);  // 歯茎ケア=力を入れすぎない
  assert.deepEqual(byNode["oldqr-d0-q1-4"], ["..._0d_result_4"]);  // しっかり派=歯ブラシ交換習慣
});

test("新QR/アマギフに無い工程（Day2/7/20）のURLは割り当てない", () => {
  const { byNode, unmatched } = deriveIdentifiers([
    { identifier: "n2", messagePack: "2d_q1_磨き残し対策_shindan", route: "新QR（アマギフ）" },
  ]);
  assert.equal(byNode["newqr-d2-q1-1"], undefined);
  assert.deepEqual(unmatched, ["n2"]);
});

test("リッチメニューのURLは工程に混ぜない（配信ではないため）", () => {
  const { byNode, richMenu } = deriveIdentifiers(REAL_PACKS);
  assert.ok(!Object.values(byNode).flat().includes("..._2d_q1_rm"));
  assert.ok(richMenu.some((r) => r.identifier === "..._2d_q1_rm"));
});

test("診断シナリオ以外のURLは無視する", () => {
  const { byNode, unmatched } = deriveIdentifiers([
    { identifier: "x", messagePack: "13_クーポン_use0-ch1", route: "旧QR" },
    { identifier: "y", messagePack: null, route: "旧QR" },
  ]);
  assert.deepEqual(byNode, {});
  assert.deepEqual(unmatched, []);
});

test("知らない選択肢名は取りこぼさず unmatched に出す", () => {
  const { unmatched } = deriveIdentifiers([
    { identifier: "z", messagePack: "7d_q2_知らない選択肢_shindan", route: "旧QR" },
  ]);
  assert.deepEqual(unmatched, ["z"]);
});

test("経路ごとの開始人数と、診断に回答した人数を分けて出す", () => {
  // 開始しただけで診断に答えていない人は、分岐のある工程の分母に入らない。
  // 両方出さないと「なぜ工程の数を足しても開始人数に届かないのか」が分からない。
  const starts = [
    ...[1, 2, 3].map((i) => start(i, SCENARIO_V3, "2026-11-24T00:00:00Z")),
    ...[4, 5].map((i) => start(i, SCENARIO_NEWQR, "2026-11-24T00:00:00Z")),
  ];
  const choices = [{ friendId: 1, q1: "磨き残し対策" }, { friendId: 2, q1: "ラクに続ける歯磨き" }];
  const summaries = routeSummaries(starts, choices);
  const v3 = summaries.find((s) => s.route === "v3");
  const newqr = summaries.find((s) => s.route === "newqr");
  assert.equal(v3.started, 3);
  assert.equal(v3.branched, 2);          // 3人目は未回答
  assert.ok(Math.abs(v3.branchRate - 2 / 3) < 1e-9);
  // 新QR/アマギフは診断に入らないので分岐の概念が無い
  assert.equal(newqr.started, 2);
  assert.equal(newqr.branched, 2);
  assert.equal(newqr.branchRate, 1);
});

test("開始者が0なら回答率はnull", () => {
  const [v3] = routeSummaries([], []);
  assert.equal(v3.started, 0);
  assert.equal(v3.branchRate, null);
});

// --- 工程別のブロック（離脱） ---
const blk = (friendId, blockedAt) => ({ friendId, blockedAt });

test("ブロックを到達した工程の窓に振り分ける", () => {
  // 通常経路の工程は 0/2/4/7/... なので、Day2の窓は[2,4)、Day4の窓は[4,7)
  const starts = [1, 2, 3, 4].map((i) => start(i, SCENARIO_V3, "2026-11-01T00:00:00Z"));
  const blocks = [
    blk(1, "2026-11-01T06:00:00Z"),  // 0.25日後 → Day0の窓[0,2)
    blk(2, "2026-11-04T00:00:00Z"),  // 3日後    → Day2の窓[2,4)
    blk(3, "2026-11-06T00:00:00Z"),  // 5日後    → Day4の窓[4,7)
  ];
  const rows = flowMetrics({
    starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, blocks,
    asOf: "2026-12-01T00:00:00Z",
  });
  const sumAt = (day) => rows.filter((r) => r.route === "v3" && r.day === day)
    .reduce((sum, r) => sum + r.blocked, 0);
  assert.equal(rows.find((r) => r.id === "v3-d4").blocked, 1);   // 5日後の1人
  // Day4より前に抜けた2人は配信されていないので分母から外れる
  assert.equal(rows.find((r) => r.id === "v3-d4").reached, 2);
  assert.equal(rows.find((r) => r.id === "v3-d4").left, 2);
  assert.equal(rows.find((r) => r.id === "v3-d4").blockRate, 1 / 2);
  assert.equal(sumAt(7), 0);
  // Day0・Day2は分岐なので、診断に答えていない人はどの分岐にも入らず数えられない
  assert.equal(sumAt(0), 0);
  assert.equal(sumAt(2), 0);
});

test("最後の工程の窓は上限なし（Day25以降のブロックも拾う）", () => {
  const starts = [start(1, SCENARIO_V3, "2026-01-01T00:00:00Z")];
  const blocks = [blk(1, "2026-06-01T00:00:00Z")];   // 151日後
  const rows = flowMetrics({
    starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, blocks,
    asOf: "2026-12-01T00:00:00Z",
  });
  assert.equal(rows.find((r) => r.id === "v3-d25").blocked, 1);
  assert.equal(rows.find((r) => r.id === "v3-d24").blocked, 0);
});

test("分岐の工程ではその選択肢の人のブロックだけ数える", () => {
  const starts = [1, 2].map((i) => start(i, SCENARIO_V3, "2026-11-01T00:00:00Z"));
  const choices = [{ friendId: 1, q1: "磨き残し対策" }, { friendId: 2, q1: "ラクに続ける歯磨き" }];
  const blocks = [blk(1, "2026-11-04T00:00:00Z")];   // 3日後 → Day2の窓
  const rows = flowMetrics({
    starts, choices, accesses: [], cvByIdentifier: {}, identifiers: {}, blocks,
    asOf: "2026-12-01T00:00:00Z",
  });
  assert.equal(rows.find((r) => r.id === "v3-d2-q1-1").blocked, 1);
  assert.equal(rows.find((r) => r.id === "v3-d2-q1-3").blocked, 0);
});

test("同じ友だちが複数回ブロックしていても初回だけ使う", () => {
  const starts = [start(1, SCENARIO_V3, "2026-11-01T00:00:00Z")];
  const blocks = [blk(1, "2026-11-10T00:00:00Z"), blk(1, "2026-11-04T00:00:00Z")];
  const rows = flowMetrics({
    starts, choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, blocks,
    asOf: "2026-12-01T00:00:00Z",
  });
  // 初回は3日後なのでDay2の窓に入る。Day4には入らない（後の10日後を使っていない証拠）
  assert.equal(rows.find((r) => r.id === "v3-d4").blocked, 0);
  // Day2は分岐で、この友だちは診断未回答なのでどの分岐にも入らない
  assert.equal(rows.filter((r) => r.day === 2).reduce((sum, r) => sum + r.blocked, 0), 0);
});

test("blocks を渡さなければ blocked は0になる", () => {
  const rows = flowMetrics({
    starts: [start(1, SCENARIO_V3, "2026-11-01T00:00:00Z")],
    choices: [], accesses: [], cvByIdentifier: {}, identifiers: {}, asOf: "2026-12-01T00:00:00Z",
  });
  assert.equal(rows.find((r) => r.id === "v3-d4").blocked, 0);
  assert.equal(rows.find((r) => r.id === "v3-d4").blockRate, 0);
});

test("clicksByIdentifier を渡すとECforce LPアクセス数からクリックとCVRを計算する", () => {
  const starts = [1, 2, 3, 4].map((i) => start(i, SCENARIO_V3, "2026-11-01T00:00:00Z"));
  const rows = flowMetrics({
    starts,
    choices: [{ friendId: 1, q1: "磨き残し対策" }],
    accesses: [],
    clicksByIdentifier: { "id_1": 93, "id_2": 7 },
    cvByIdentifier: { "id_1": 5, "id_2": 0 },
    identifiers: { "v3-d0-q1-1": ["id_1", "id_2"] },
    asOf: "2026-12-01T00:00:00Z",
  });
  const d0 = rows.find((r) => r.id === "v3-d0-q1-1");
  assert.equal(d0.measured, true);
  assert.equal(d0.clicks, 100);
  assert.equal(d0.clickFriends, 0);
  assert.equal(d0.cv, 5);
  assert.equal(d0.cvr, 0.05);
});

test("isIsoDate は実在する YYYY-MM-DD のみ true を返す", () => {
  assert.equal(isIsoDate("2026-11-24"), true);
  assert.equal(isIsoDate("2026-02-29"), false);
  assert.equal(isIsoDate("2026/11/24"), false);
  assert.equal(isIsoDate("invalid"), false);
});

test("jstDateFromIso はUTCタイムスタンプをJSTの暦日に変換する", () => {
  assert.equal(jstDateFromIso("2026-11-23T14:59:59Z"), "2026-11-23");
  assert.equal(jstDateFromIso("2026-11-23T15:00:00Z"), "2026-11-24");
  assert.equal(jstDateFromIso("invalid"), "");
});

test("isDateInRange は両端含む範囲で判定し、未指定時は全件通す", () => {
  assert.equal(isDateInRange("2026-11-23", undefined), true);
  assert.equal(isDateInRange("2026-11-23", { dateFrom: "2026-11-24" }), false);
  assert.equal(isDateInRange("2026-11-24", { dateFrom: "2026-11-24" }), true);
  assert.equal(isDateInRange("2026-11-30", { dateFrom: "2026-11-24", dateTo: "2026-11-30" }), true);
  assert.equal(isDateInRange("2026-12-01", { dateFrom: "2026-11-24", dateTo: "2026-11-30" }), false);
});

test("effectiveAsOfForRange は過去日の dateTo 指定時にその日のJST終端を返す", () => {
  const now = "2026-12-09T03:00:00.000Z";
  assert.equal(effectiveAsOfForRange(now, undefined), now);
  assert.equal(effectiveAsOfForRange(now, "2026-11-30"), "2026-11-30T14:59:59.999Z");
  assert.equal(effectiveAsOfForRange(now, "2026-12-31"), now);
});
