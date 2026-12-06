/** Current imported friend population, NOT a historical or purchase observation cohort. */
export function summarizeDiagnosis(
  friendIds: readonly number[],
  q1FriendIds: readonly number[],
) {
  const friends = new Set(friendIds);
  const answers = new Set(q1FriendIds);
  let answeredFriends = 0;
  let unmatchedAnswerFriends = 0;
  for (const id of answers) {
    if (friends.has(id)) answeredFriends++;
    else unmatchedAnswerFriends++;
  }
  return {
    totalFriends: friends.size,
    answeredFriends,
    unansweredFriends: friends.size - answeredFriends,
    unmatchedAnswerFriends,
    subscriptionStatus: "not_connected" as const,
  };
}
