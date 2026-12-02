import type { DeliveryEvent } from "./ma-deliveries-row.js";
import type { OptoutRow } from "./newsletter-types.js";
import type { SameDayStepOutcomes, StepOutcomeMetrics } from "@workspace/api-zod";

interface OutcomeAcc { opportunities: number; customers: Set<string>; optouts: number }
const accumulator = (): OutcomeAcc => ({ opportunities: 0, customers: new Set(), optouts: 0 });
const metrics = (acc: OutcomeAcc): StepOutcomeMetrics => ({
  opportunities: acc.opportunities, customers: acc.customers.size, optouts: acc.optouts,
  rate: acc.opportunities ? acc.optouts / acc.opportunities : null,
});
const validDate = (date: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
};
const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * Observational, non-overlapping follow-up windows, NOT causal attribution.
 * Input is completed step email history classified using the full source.
 * Selected dates choose INDEX delivery days; follow-up may extend beyond `to`.
 * Each customer can enter another window only AFTER the previous one ends.
 * Consequently the denominator is person-opportunities, not unique people.
 */
export function analyzeStepDeliveryOutcomes(
  stepEvents: readonly DeliveryEvent[],
  optouts: readonly OptoutRow[],
  options: {
    from?: string; to?: string; followupDays?: number;
    observationFrom: string | null; observationTo: string | null;
  },
): SameDayStepOutcomes {
  const windowDays = options.followupDays ?? 7;
  if (![1, 3, 7, 14].includes(windowDays)) throw new Error("Unsupported follow-up duration");
  const observationFrom = options.observationFrom && validDate(options.observationFrom) ? options.observationFrom : null;
  const observationTo = options.observationTo && validDate(options.observationTo) ? options.observationTo : null;
  const firstOptouts = new Map<string, string>();
  for (const row of optouts) {
    const code = row.customerCode.trim();
    const date = row.optoutDate;
    if (!code || !validDate(date)) continue;
    const previous = firstOptouts.get(code);
    if (!previous || date < previous) firstOptouts.set(code, date);
  }
  const byCustomer = new Map<string, Map<string, DeliveryEvent[]>>();
  for (const event of stepEvents) {
    const code = event.customerCode.trim();
    if (!code || !validDate(event.date) ||
      (options.from && event.date < options.from) || (options.to && event.date > options.to)) continue;
    const days = byCustomer.get(code) ?? new Map<string, DeliveryEvent[]>();
    const rows = days.get(event.date) ?? [];
    rows.push(event);
    days.set(event.date, rows);
    byCustomer.set(code, days);
  }
  const definitions = [
    { key: "single", label: "1通" },
    ...[2, 3, 4, 5, 6, 7].map((n) => ({ key: `multi_${n}`, label: `${n}通（複数ステップ）` })),
    { key: "multi_8plus", label: "8通以上（複数ステップ）" },
    { key: "repeat", label: "同一・不明ステップの複数通" },
  ];
  const groups = new Map(definitions.map(({ key }) => [key, accumulator()]));
  const candidates = new Map(definitions.map(({ key }) => [key, 0]));
  const daily = new Map<string, OutcomeAcc>();
  const monthly = new Map<string, OutcomeAcc>();
  const summary = accumulator();
  const excluded = { overlapping: 0, alreadyOptedOut: 0, sameDayUnknown: 0, immature: 0, beforeObservation: 0 };
  for (const [code, days] of byCustomer) {
    let nextAllowed: string | null = null;
    const firstOptout = firstOptouts.get(code);
    for (const [date, rows] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
      const nodes = new Set(rows.filter((r) => r.nodeId.trim()).map((r) => JSON.stringify([r.scenarioName, r.nodeId])));
      const group = rows.length === 1 ? "single" : nodes.size < 2 ? "repeat"
        : rows.length >= 8 ? "multi_8plus" : `multi_${rows.length}`;
      candidates.set(group, candidates.get(group)! + 1);
      if (!daily.has(date)) daily.set(date, accumulator());
      const month = date.slice(0, 7);
      if (!monthly.has(month)) monthly.set(month, accumulator());
      if (nextAllowed && date < nextAllowed) { excluded.overlapping++; continue; }
      if (firstOptout && firstOptout < date) { excluded.alreadyOptedOut++; continue; }
      if (firstOptout === date) { excluded.sameDayUnknown++; continue; }
      if (!observationFrom || date < observationFrom) { excluded.beforeObservation++; continue; }
      const followupEnd = addDays(date, windowDays);
      nextAllowed = addDays(followupEnd, 1);
      if (!observationTo || followupEnd > observationTo) { excluded.immature++; continue; }
      const converted = !!firstOptout && firstOptout > date && firstOptout <= followupEnd;
      for (const acc of [summary, groups.get(group)!, daily.get(date)!, monthly.get(month)!]) {
        acc.opportunities++;
        acc.customers.add(code);
        acc.optouts += Number(converted);
      }
    }
  }
  const periods = (map: Map<string, OutcomeAcc>) => [...map].sort(([a], [b]) => a.localeCompare(b))
    .map(([period, acc]) => ({ period, metrics: metrics(acc) }));
  return {
    windowDays, observationFrom, observationTo,
    summary: metrics(summary), bySendCount: definitions.map((d) => ({
      ...d, metrics: metrics(groups.get(d.key)!),
      candidateOpportunities: candidates.get(d.key)!,
      excludedOpportunities: candidates.get(d.key)! - groups.get(d.key)!.opportunities,
    })),
    daily: periods(daily), monthly: periods(monthly), excluded,
  };
}
