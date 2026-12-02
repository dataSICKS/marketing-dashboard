interface CalendarRange { from: string; to: string }

/** The shared calendar uses slashes; API filters use ISO dates or YYYY-MM. */
export function toOptoutCalendarRange(from: string, to: string, months = false): CalendarRange | null {
  if (!from || !to) return null;
  if (!months) return { from: from.replaceAll("-", "/"), to: to.replaceAll("-", "/") };
  const [year, month] = to.split("-").map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    from: `${from.replace("-", "/")}/01`,
    to: `${to.replace("-", "/")}/${String(lastDay).padStart(2, "0")}`,
  };
}

export function fromOptoutCalendarRange(range: CalendarRange | null, months = false): CalendarRange {
  const length = months ? 7 : 10;
  return {
    from: range?.from.replaceAll("/", "-").slice(0, length) ?? "",
    to: range?.to.replaceAll("/", "-").slice(0, length) ?? "",
  };
}
