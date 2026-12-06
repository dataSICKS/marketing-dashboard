import test from "node:test";
import assert from "node:assert/strict";
import { summarizeDiagnosis } from "./liny-diagnosis-summary.ts";

test("groups partition unique friends; multiple Q1 tags do not double count", () => {
  const result = summarizeDiagnosis([1, 2, 2, 3, 4], [1, 1, 2, 9, 9]);
  assert.deepEqual(result, {
    totalFriends: 4, answeredFriends: 2, unansweredFriends: 2,
    unmatchedAnswerFriends: 1, subscriptionStatus: "not_connected",
  });
  assert.equal(result.answeredFriends + result.unansweredFriends, result.totalFriends);
});

test("empty input is an empty snapshot, not fabricated subscription results", () => {
  const result = summarizeDiagnosis([], []);
  assert.equal(result.totalFriends, 0);
  assert.equal(result.answeredFriends, 0);
  assert.equal(result.unansweredFriends, 0);
  assert.equal(result.subscriptionStatus, "not_connected");
  assert.equal("cv" in result, false);
  assert.equal("cvr" in result, false);
});
