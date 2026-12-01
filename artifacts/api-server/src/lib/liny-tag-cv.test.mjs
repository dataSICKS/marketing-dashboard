import assert from "node:assert/strict";
import { test } from "node:test";
import {
  jstDate, jstMonth, firstAttachment, lagDays, tagProfile, lagDistribution,
  cohortCvr, pivotCvr, branchCvr, fromTouchpointPasses, blockCohorts, jstWeekStart,
} from "./liny-tag-cv.ts";

const CV = 10767081;      // 購入完了
const BRANCH = 10642279;  // 診断Q1：磨き残し対策

const friend = (friendId, createdAt) => ({ friendId, createdAt });
const attach = (friendId, tagId, attachedAt) => ({ friendId, tagId, attachedAt });

test("SupabaseのUTCをJSTの日付に直す", () => {
  // 以前ここで9時間ぶんずれて「11/30は0人」と誤報した
  assert.equal(jstDate("2026-11-29T15:30:00Z"), "2026-11-30");
  assert.equal(jstDate("2026-11-29T14:59:00Z"), "2026-11-29");
  assert.equal(jstMonth("2026-10-31T15:00:00Z"), "2026-11");
  assert.equal(jstDate("おかしな値"), "");
});

test("同じ組み合わせが複数あっても初回の付与だけを使う", () => {
  // 2回目の購入や定期の再開で履歴が増える。初回CV日で測る。
  const first = firstAttachment([
    attach(1, CV, "2026-11-20T01:00:00Z"),
    attach(1, CV, "2026-03-01T01:00:00Z"),
    attach(1, CV, "2026-07-01T01:00:00Z"),
  ]);
  assert.equal(first.get(`1:${CV}`), "2026-03-01T01:00:00Z");
  assert.equal(first.size, 1);
});

test("付与日時が空の履歴は無視する", () => {
  assert.equal(firstAttachment([attach(1, CV, "")]).size, 0);
});

test("友だち追加からの日数を出す", () => {
  assert.equal(lagDays("2026-11-01T00:00:00Z", "2026-11-11T00:00:00Z"), 10);
  assert.equal(lagDays("2026-11-01T00:00:00Z", "2026-11-01T12:00:00Z"), 0.5);
  assert.equal(lagDays("x", "2026-11-01T00:00:00Z"), null);
});

test("同日付与ばかりのタグは追加時属性と判定してCVに使わせない", () => {
  // 実データの 定期あり(9482578) は1,198人の89.6%が同日。これをCVにすると
  // 追加前から定期を持っていた人をCVに数えてしまう。
  const friends = Array.from({ length: 100 }, (_, i) => friend(i, "2026-05-01T00:00:00Z"));
  const events = Array.from({ length: 95 }, (_, i) => attach(i, 9482578, "2026-05-01T03:00:00Z"));
  events.push(attach(95, 9482578, "2026-09-01T00:00:00Z"));
  const profile = tagProfile(friends, events, 9482578);
  assert.equal(profile.kind, "signup-attribute");
  assert.equal(profile.holders, 96);
  assert.ok(profile.sameDayRate > 0.98);
  assert.match(profile.note, /追加時点の属性/);
});

test("日数を置いて付くタグはイベントと判定する", () => {
  // 実データの ステップ配信⑦(1,906人・中央値19.7日後・同日率0%) がこの形
  const friends = Array.from({ length: 50 }, (_, i) => friend(i, "2026-05-01T00:00:00Z"));
  const events = friends.map((f) => attach(f.friendId, 9765948, "2026-05-21T00:00:00Z"));
  const profile = tagProfile(friends, events, 9765948);
  assert.equal(profile.kind, "event");
  assert.equal(profile.medianLagDays, 20);
  assert.equal(profile.sameDayRate, 0);
  assert.match(profile.note, /イベントとして使えます/);
});

test("同日率が中途半端でも中央値が小さければ追加時属性と判定する", () => {
  // 実データの 購入あり(9483332) は同日率74.4%・中央値0.0日。
  // 同日率90%を閾値にしていたら「混在」になり、CVタグとして使われてしまう。
  const friends = Array.from({ length: 100 }, (_, i) => friend(i, "2026-05-01T00:00:00Z"));
  const events = [
    ...Array.from({ length: 74 }, (_, i) => attach(i, 9483332, "2026-05-01T06:00:00Z")),
    ...Array.from({ length: 26 }, (_, i) => attach(74 + i, 9483332, "2026-09-01T00:00:00Z")),
  ];
  const profile = tagProfile(friends, events, 9483332);
  assert.equal(profile.holders, 100);
  assert.equal(profile.sameDayRate, 0.74);
  assert.equal(profile.medianLagDays, 0.25);
  assert.equal(profile.kind, "signup-attribute");
});

test("中央値が2日以上あればイベント。同日付与が混ざっていても優先する", () => {
  // サイトQR_3回以上_子あり は同日率13.7%・中央値28.8日でイベント型
  const friends = Array.from({ length: 100 }, (_, i) => friend(i, "2026-05-01T00:00:00Z"));
  const events = [
    ...Array.from({ length: 14 }, (_, i) => attach(i, 9472899, "2026-05-01T06:00:00Z")),
    ...Array.from({ length: 86 }, (_, i) => attach(14 + i, 9472899, "2026-05-29T00:00:00Z")),
  ];
  const profile = tagProfile(friends, events, 9472899);
  assert.equal(profile.kind, "event");
  assert.equal(profile.medianLagDays, 28);
});

test("一度も付与されていないタグは判定できないと言う", () => {
  // 購入完了 が今まさにこの状態（2026-12-01時点で0人）
  const profile = tagProfile([friend(1, "2026-05-01T00:00:00Z")], [], CV);
  assert.equal(profile.holders, 0);
  assert.equal(profile.kind, "mixed");
  assert.match(profile.note, /一度も付与されていない/);
});

test("付与が追加より前になっている件数を数える", () => {
  const profile = tagProfile(
    [friend(1, "2026-05-10T00:00:00Z")],
    [attach(1, CV, "2026-05-01T00:00:00Z")],
    CV,
  );
  assert.equal(profile.negativeLag, 1);
});

test("CVまでの日数を区切りごとに分ける", () => {
  const friends = [friend(1, "2026-01-01T00:00:00Z"), friend(2, "2026-01-01T00:00:00Z"),
                   friend(3, "2026-01-01T00:00:00Z"), friend(4, "2026-01-01T00:00:00Z")];
  const events = [
    attach(1, CV, "2026-01-01T05:00:00Z"),  // 当日
    attach(2, CV, "2026-01-04T00:00:00Z"),  // 3日後
    attach(3, CV, "2026-01-21T00:00:00Z"),  // 20日後
    attach(4, CV, "2026-05-01T00:00:00Z"),  // 120日後
  ];
  const distribution = lagDistribution(friends, events, CV);
  assert.equal(distribution.total, 4);
  const byLabel = Object.fromEntries(distribution.buckets.map((b) => [b.label, b.count]));
  assert.deepEqual(byLabel, { "当日": 1, "1〜7日": 1, "8〜30日": 1, "31〜90日": 0, "91日以上": 1 });
});

test("コホートCVRの分母は窓の日数を経過した人だけにする", () => {
  // ここを間違えると「最近のコホートは悪い」という嘘が必ず出る
  const friends = [
    friend(1, "2026-09-01T00:00:00Z"), friend(2, "2026-09-02T00:00:00Z"),  // 満了済み
    friend(3, "2026-11-28T00:00:00Z"), friend(4, "2026-11-29T00:00:00Z"),  // まだ30日経っていない
  ];
  const events = [attach(1, CV, "2026-09-10T00:00:00Z")];
  const rows = cohortCvr(friends, events, CV, { windowDays: 30, asOf: "2026-12-01T00:00:00Z" });

  const september = rows.find((r) => r.month === "2026-09");
  assert.equal(september.matured, 2);
  assert.equal(september.converted, 1);
  assert.equal(september.cvr, 0.5);
  assert.equal(september.complete, true);

  const november = rows.find((r) => r.month === "2026-11");
  assert.equal(november.friends, 2);
  assert.equal(november.matured, 0);     // 分母に入れない
  assert.equal(november.cvr, null);      // 率を出さない
  assert.equal(november.complete, false);
});

test("窓を越えたCVはコホートCVRに数えない", () => {
  const friends = [friend(1, "2026-01-01T00:00:00Z")];
  const events = [attach(1, CV, "2026-03-01T00:00:00Z")];  // 59日後
  const [row] = cohortCvr(friends, events, CV, { windowDays: 30, asOf: "2026-12-01T00:00:00Z" });
  assert.equal(row.converted, 0);
  const [wide] = cohortCvr(friends, events, CV, { windowDays: 90, asOf: "2026-12-01T00:00:00Z" });
  assert.equal(wide.converted, 1);
});

test("11/24の前後で追加コホートのCVRを比べる。窓は対称にする", () => {
  const friends = [
    friend(1, "2026-11-20T00:00:00Z"), friend(2, "2026-11-21T00:00:00Z"),  // 施策前
    friend(3, "2026-11-25T00:00:00Z"), friend(4, "2026-11-26T00:00:00Z"),  // 施策後
  ];
  const events = [attach(1, CV, "2026-11-22T00:00:00Z"), attach(3, CV, "2026-11-26T00:00:00Z"),
                  attach(4, CV, "2026-11-27T00:00:00Z")];
  const result = pivotCvr(friends, events, CV, { pivot: "2026-11-24", asOf: "2026-12-01", windowDays: 3 });
  assert.equal(result.spanDays, 8);                       // 11/24〜12/01
  assert.equal(result.before.from, "2026-11-16");         // 前も8日
  assert.equal(result.before.to, "2026-11-23");
  assert.equal(result.after.from, "2026-11-24");
  assert.equal(result.before.cvr, 0.5);                   // 2人中1人
  assert.equal(result.after.cvr, 1);                      // 2人中2人
  assert.equal(result.deltaPoints, 0.5);
});

test("施策直後は窓を満了した人がいないので比較しない", () => {
  const friends = [friend(1, "2026-11-25T00:00:00Z")];
  const result = pivotCvr(friends, [], CV, { pivot: "2026-11-24", asOf: "2026-11-26", windowDays: 30 });
  assert.equal(result.after.matured, 0);
  assert.equal(result.after.cvr, null);
  assert.equal(result.deltaPoints, null);                 // 差を出さない
});

test("基準日が未来なら比較できない", () => {
  assert.equal(pivotCvr([], [], CV, { pivot: "2026-12-10", asOf: "2026-12-01", windowDays: 30 }), null);
});

test("診断の分岐別CV率は分岐タグより後のCVだけ数える", () => {
  const friends = [friend(1, "2026-11-25T00:00:00Z"), friend(2, "2026-11-25T00:00:00Z"),
                   friend(3, "2026-11-25T00:00:00Z")];
  const events = [
    attach(1, BRANCH, "2026-11-25T01:00:00Z"), attach(1, CV, "2026-11-28T00:00:00Z"),  // 回答後にCV
    attach(2, BRANCH, "2026-11-25T01:00:00Z"), attach(2, CV, "2026-11-25T00:30:00Z"),  // 回答前にCV
    attach(3, BRANCH, "2026-11-25T01:00:00Z"),                                          // CVなし
  ];
  const [row] = branchCvr(friends, events, { cvTagId: CV, branchTagIds: [BRANCH] });
  assert.equal(row.holders, 3);
  assert.equal(row.converted, 1);
  assert.ok(Math.abs(row.cvr - 1 / 3) < 1e-9);
});

test("分岐別CV率に窓を付けられる", () => {
  const friends = [friend(1, "2026-01-01T00:00:00Z")];
  const events = [attach(1, BRANCH, "2026-01-01T00:00:00Z"), attach(1, CV, "2026-03-01T00:00:00Z")];
  assert.equal(branchCvr(friends, events, { cvTagId: CV, branchTagIds: [BRANCH], windowDays: 30 })[0].converted, 0);
  assert.equal(branchCvr(friends, events, { cvTagId: CV, branchTagIds: [BRANCH] })[0].converted, 1);
});

test("流入経路の通過をそのまま既存の計算に通せる", () => {
  // CVはタグより流入経路で測るほうが向いている（複数回通過が別の行で来る・query_paramsがある）
  const passes = [
    { friendId: 1, touchpointId: 2568739, passedAt: "2026-11-02T10:41:50+09:00" },
    { friendId: 2, touchpointId: 2568739, passedAt: "2026-10-31T11:45:31+09:00" },
    { friendId: 2, touchpointId: 2568739, passedAt: "2026-10-31T12:29:55+09:00" },
  ];
  const events = fromTouchpointPasses(passes);
  assert.equal(events.length, 3);
  assert.equal(events[0].tagId, 2568739);

  // 複数回通過しても初回だけを使う
  const first = firstAttachment(events);
  assert.equal(first.size, 2);
  assert.equal(first.get("2:2568739"), "2026-10-31T11:45:31+09:00");

  // JSTで返るタイムゾーン付きの値でも日数が正しく出る
  const friends = [{ friendId: 1, createdAt: "2026-10-08T01:41:50Z" }];
  const profile = tagProfile(friends, events, 2568739);
  assert.equal(profile.holders, 1);
  assert.equal(profile.medianLagDays, 25);
  assert.equal(profile.kind, "event");
});

// --- コホート別ブロック率 ---
const block = (friendId, blockedAt) => ({ friendId, blockedAt });

test("週初は月曜に寄せる（JST）", () => {
  // 施策開始の 2026-11-24 は**火曜**。その週の月曜は 11-23
  assert.equal(jstWeekStart("2026-11-23T00:00:00Z"), "2026-11-23"); // 月曜はそのまま
  assert.equal(jstWeekStart("2026-11-24T00:00:00Z"), "2026-11-23"); // 火曜
  assert.equal(jstWeekStart("2026-11-29T00:00:00Z"), "2026-11-23"); // 日曜 → 同じ週
  assert.equal(jstWeekStart("2026-11-30T00:00:00Z"), "2026-11-30"); // 次の月曜
  // UTC 15:00 は翌日のJST。週も繰り上がる
  assert.equal(jstWeekStart("2026-11-29T15:00:00Z"), "2026-11-30");
});

test("窓ごとに分母を変える。満了していない窓は率を出さない", () => {
  const friends = [
    friend(1, "2026-09-01T00:00:00Z"), friend(2, "2026-09-02T00:00:00Z"),
    friend(3, "2026-11-29T00:00:00Z"),
  ];
  const blocks = [block(1, "2026-09-01T06:00:00Z")];  // 当日ブロック
  const rows = blockCohorts(friends, blocks, {
    grain: "month", windows: [1, 7, 30], asOf: "2026-12-01T00:00:00Z",
  });
  const sep = rows.find((r) => r.cohort === "2026-09");
  assert.deepEqual(sep.windows.map((w) => [w.days, w.matured, w.blocked]), [[1, 2, 1], [7, 2, 1], [30, 2, 1]]);
  assert.equal(sep.windows[0].rate, 0.5);
  assert.ok(sep.windows.every((w) => w.complete));

  const nov = rows.find((r) => r.cohort === "2026-11");
  assert.equal(nov.friends, 1);
  assert.equal(nov.windows[0].matured, 1);          // 1日窓は満了
  assert.equal(nov.windows[2].matured, 0);          // 30日窓はまだ
  assert.equal(nov.windows[2].rate, null);
  assert.equal(nov.windows[2].complete, false);
});

test("即ブロック（追加と同時刻）を当日に数える", () => {
  // 実データでは追加日時との差が -0.00日 になる。マイナスを捨てると当日が過少になる
  const friends = [friend(1, "2026-09-01T10:00:00.500Z")];
  const blocks = [block(1, "2026-09-01T10:00:00.000Z")];
  const [row] = blockCohorts(friends, blocks, { grain: "month", windows: [1], asOf: "2026-12-01T00:00:00Z" });
  assert.equal(row.windows[0].blocked, 1);
});

test("窓を越えたブロックは数えない", () => {
  const friends = [friend(1, "2026-09-01T00:00:00Z")];
  const blocks = [block(1, "2026-09-20T00:00:00Z")];   // 19日後
  const [row] = blockCohorts(friends, blocks, { grain: "month", windows: [7, 30], asOf: "2026-12-01T00:00:00Z" });
  assert.equal(row.windows[0].blocked, 0);
  assert.equal(row.windows[1].blocked, 1);
});

test("同じ友だちが複数回ブロックしていても1回だけ数える", () => {
  const friends = [friend(1, "2026-09-01T00:00:00Z")];
  const blocks = [block(1, "2026-09-10T00:00:00Z"), block(1, "2026-09-02T00:00:00Z")];
  const [row] = blockCohorts(friends, blocks, { grain: "month", windows: [30], asOf: "2026-12-01T00:00:00Z" });
  assert.equal(row.windows[0].blocked, 1);
  // 初回(9/2)を使うので7日窓にも入る
  const [w7] = blockCohorts(friends, blocks, { grain: "month", windows: [7], asOf: "2026-12-01T00:00:00Z" });
  assert.equal(w7.windows[0].blocked, 1);
});

test("週別でも集計できる", () => {
  const friends = [friend(1, "2026-11-24T00:00:00Z"), friend(2, "2026-11-26T00:00:00Z"),
                   friend(3, "2026-12-01T00:00:00Z")];
  const rows = blockCohorts(friends, [], { grain: "week", windows: [1], asOf: "2026-12-02T00:00:00Z" });
  // 11/24(火)と11/26(木)は同じ週(月曜=11/23)、12/01(火)は次の週(月曜=11/30)
  assert.deepEqual(rows.map((r) => [r.cohort, r.friends]), [["2026-11-23", 2], ["2026-11-30", 1]]);
});
