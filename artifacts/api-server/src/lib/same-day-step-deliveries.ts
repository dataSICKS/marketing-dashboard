import type { SameDayStepMetrics } from "@workspace/api-zod";
import type { DeliveryEvent } from "./ma-deliveries-row.js";

interface Accumulator {
  recipients: Set<string>;
  affected: Set<string>;
  deliveries: number;
  affectedCustomerDays: number;
  affectedDeliveries: number;
  crossScenarioCustomerDays: number;
  maxPerCustomer: number;
}

const empty = (): Accumulator => ({
  recipients: new Set(), affected: new Set(), deliveries: 0,
  affectedCustomerDays: 0, affectedDeliveries: 0, crossScenarioCustomerDays: 0, maxPerCustomer: 0,
});
const metrics = (acc: Accumulator): SameDayStepMetrics => ({
  recipientCustomers: acc.recipients.size,
  deliveries: acc.deliveries,
  affectedCustomers: acc.affected.size,
  affectedCustomerDays: acc.affectedCustomerDays,
  affectedDeliveries: acc.affectedDeliveries,
  crossScenarioCustomerDays: acc.crossScenarioCustomerDays,
  maxPerCustomer: acc.maxPerCustomer,
});
const validDate = (date: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
};

/**
 * Input must already be completed STEP email events. Classify scenarios against the FULL
 * history before calling this function, never against the requested date range.
 * No opt-out/purchase cohort restriction: this describes deliveries, not causality.
 * Keep every event. Same-node repeats count as emails but are not, on their own,
 * evidence of receiving multiple DISTINCT steps.
 */
export function analyzeSameDayStepDeliveries(
  stepEvents: readonly DeliveryEvent[],
  filters: { from?: string; to?: string },
  fetchedAt: string,
) {
  let availableFrom: string | null = null;
  let availableTo: string | null = null;
  const groups = new Map<string, Map<string, DeliveryEvent[]>>();
  for (const event of stepEvents) {
    if (!event.customerCode || !validDate(event.date)) continue;
    if (availableFrom === null || event.date < availableFrom) availableFrom = event.date;
    if (availableTo === null || event.date > availableTo) availableTo = event.date;
    if ((filters.from && event.date < filters.from) || (filters.to && event.date > filters.to)) continue;
    const customers = groups.get(event.date) ?? new Map<string, DeliveryEvent[]>();
    const rows = customers.get(event.customerCode) ?? [];
    rows.push(event);
    customers.set(event.customerCode, rows);
    groups.set(event.date, customers);
  }
  const from = filters.from ?? availableFrom;
  const to = filters.to ?? availableTo;
  const summary = empty();
  const daily = new Map<string, Accumulator>();
  const monthly = new Map<string, Accumulator>();
  const distribution = new Map<number, { sendCount: number; customerDays: number; deliveries: number }>();

  // Densify only inside the actual recorded range. No invented zeroes outside coverage.
  if (from && to && availableFrom && availableTo) {
    const start = from > availableFrom ? from : availableFrom;
    const end = to < availableTo ? to : availableTo;
    for (let date = start; date <= end;) {
      daily.set(date, empty());
      if (!monthly.has(date.slice(0, 7))) monthly.set(date.slice(0, 7), empty());
      const time = Date.parse(`${date}T00:00:00Z`) + 86400000;
      date = new Date(time).toISOString().slice(0, 10);
    }
  }
  for (const [date, customers] of groups) {
    const dayAcc = daily.get(date)!;
    const monthAcc = monthly.get(date.slice(0, 7))!;
    for (const [customerCode, rows] of customers) {
      const steps = new Set(rows.filter((r) => r.nodeId.trim()).map((r) => JSON.stringify([r.scenarioName, r.nodeId])));
      const isAffected = steps.size >= 2;
      const crossScenario = new Set(rows.map((r) => r.scenarioName.trim()).filter(Boolean)).size >= 2;
      for (const acc of [summary, monthAcc, dayAcc]) {
        acc.recipients.add(customerCode);
        acc.deliveries += rows.length;
        if (!isAffected) continue;
        acc.affected.add(customerCode);
        acc.affectedCustomerDays++;
        acc.affectedDeliveries += rows.length;
        acc.crossScenarioCustomerDays += Number(crossScenario);
        acc.maxPerCustomer = Math.max(acc.maxPerCustomer, rows.length);
      }
      if (isAffected) {
        const bucket = distribution.get(rows.length) ?? { sendCount: rows.length, customerDays: 0, deliveries: 0 };
        bucket.customerDays++;
        bucket.deliveries += rows.length;
        distribution.set(rows.length, bucket);
      }
    }
  }
  const periods = (entries: Map<string, Accumulator>) =>
    [...entries].sort(([a], [b]) => a.localeCompare(b)).map(([period, acc]) => ({ period, metrics: metrics(acc) }));
  return {
    from, to, availableFrom, availableTo, fetchedAt,
    summary: metrics(summary),
    daily: periods(daily),
    monthly: periods(monthly),
    distribution: [...distribution.values()].sort((a, b) => a.sendCount - b.sendCount),
  };
}
