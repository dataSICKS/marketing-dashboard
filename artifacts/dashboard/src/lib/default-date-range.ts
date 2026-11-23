/** Today plus the preceding 29 local calendar days (inclusive). */
export function recentDateRange(now = new Date(), separator = "/") {
  const from = new Date(now);
  from.setDate(from.getDate() - 29);
  const format = (date: Date) =>
    [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join(separator);
  return { from: format(from), to: format(now) };
}

/** LTV cohorts are selectable by month, not individual purchase dates. */
export function recentMonthRange(now = new Date()) {
  const { from, to } = recentDateRange(now, "-");
  return { from: from.slice(0, 7), to: to.slice(0, 7) };
}
