import type { LtvOptoutAnalysis, LtvOptoutCustomer } from "@workspace/api-zod";
import type { LtvRow } from "./ltv-types.js";
import type { OptoutRow } from "./newsletter-types.js";

export interface ObservedMail {
  customerCode: string;
  date: string;
}

export interface MailHistory {
  rows: ObservedMail[];
  from: string | null;
  to: string | null;
  rawRows: number;
  excludedRows: number;
  duplicateRows: number;
  invalidRows: number;
  available: boolean;
  error: string | null;
}

/** Date-only source values are Japanese calendar dates, not UTC instants. */
export function normalizeAnalysisDate(value: unknown): string | null {
  const text = String(value ?? "").trim();
  if (/T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const instant = new Date(text);
    if (!Number.isFinite(instant.getTime())) return null;
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
  }
  const match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[ T])/);
  if (!match) return null;
  const [, y, m, d] = match;
  const result = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const parsed = new Date(`${result}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === result ? result : null;
}

export interface OptoutAnalysisFilters {
  monthFrom?: string;
  monthTo?: string;
  optoutFrom?: string;
  optoutTo?: string;
  customerCode?: string;
  page?: number;
  pageSize?: number;
}

export function analyzeOptoutTiming(
  purchases: readonly LtvRow[],
  optouts: readonly OptoutRow[],
  mail: MailHistory,
  filters: OptoutAnalysisFilters = {},
  metadata: { purchaseSyncedAt: string | null; fetchedAt: string },
): LtvOptoutAnalysis {
  const customers = new Map<string, { firstMonth: string | null; subscriptions: Set<string> }>();
  for (const row of purchases) {
    const code = row.customerCode.trim();
    if (!code) continue;
    const entry = customers.get(code) ?? { firstMonth: null, subscriptions: new Set<string>() };
    const date = normalizeAnalysisDate(row.firstOrderMonth);
    const month = date?.slice(0, 7) ?? null;
    if (month && (!entry.firstMonth || month < entry.firstMonth)) entry.firstMonth = month;
    if (row.subsOrderCode.trim()) entry.subscriptions.add(row.subsOrderCode.trim());
    customers.set(code, entry);
  }
  const events = new Map<string, Set<string>>();
  const optoutDates: string[] = [];
  for (const row of optouts) {
    const code = row.customerCode.trim();
    const date = normalizeAnalysisDate(row.optoutDate);
    if (!code || !date) continue;
    const dates = events.get(code) ?? new Set<string>();
    dates.add(date);
    events.set(code, dates);
    optoutDates.push(date);
  }
  optoutDates.sort();
  const mailByCustomer = new Map<string, string[]>();
  if (mail.available) {
    for (const event of mail.rows) {
      const dates = mailByCustomer.get(event.customerCode) ?? [];
      dates.push(event.date);
      mailByCustomer.set(event.customerCode, dates);
    }
  }
  /**
   * 互換性のため残している旧・全体集計。期間条件や配信と解除の前後関係を
   * 揃えていないので、画面のKPIには使わない。表示は下の deliveryFunnel を使う。
   *
   * 分母は配信履歴に1件以上ある顧客だけ。配信していない相手の解除は分子からも外れる
   * （別経路で解除した人・そもそも配信対象でない人を混ぜると率の意味が無くなる）。
   * 購入データとは無関係なので、購入が無い購読者も正しく数えられる。
   *
   * ⚠️ 分母は**取得できている配信履歴の範囲**。MAのCSVは手で書き出すため全部は揃っておらず、
   * 書き出していないシナリオしか受け取っていない顧客は分母に入らない。
   */
  const deliveredCustomers = new Set(mailByCustomer.keys());
  let deliveryTargetOptouts = 0;
  for (const code of events.keys()) if (deliveredCustomers.has(code)) deliveryTargetOptouts += 1;
  const deliveryTargetCustomers = deliveredCustomers.size;

  // The displayed funnel has one recipient cohort and one observation window.
  // Keep legacy global summary fields above for API compatibility, but never
  // mix them with filtered purchase-linked opt-outs in the displayed KPI.
  const funnelFrom = filters.optoutFrom ?? mail.from;
  const funnelTo = filters.optoutTo ?? [mail.to, optoutDates.at(-1) ?? null]
    .filter((date): date is string => !!date).sort().at(-1) ?? null;
  const firstDeliveries = new Map<string, string>();
  if (mail.available) {
    for (const event of mail.rows) {
      const code = event.customerCode.trim();
      const date = normalizeAnalysisDate(event.date);
      if (!code || !date || (funnelFrom && date < funnelFrom) || (funnelTo && date > funnelTo)) continue;
      if (filters.customerCode && !code.includes(filters.customerCode.trim())) continue;
      if (filters.monthFrom || filters.monthTo) {
        const month = customers.get(code)?.firstMonth;
        if (!month || (filters.monthFrom && month < filters.monthFrom) || (filters.monthTo && month > filters.monthTo)) continue;
      }
      const previous = firstDeliveries.get(code);
      if (!previous || date < previous) firstDeliveries.set(code, date);
    }
  }
  let funnelOptouts = 0;
  let funnelSameDay = 0;
  const confirmedFunnelOptouts = new Map<string, string>();
  for (const [code, firstDelivery] of firstDeliveries) {
    // Fix the FIRST eligible event before counting: do not skip an ambiguous
    // same-day opt-out and promote a later re-opt-out to a confirmed conversion.
    const firstOptout = [...(events.get(code) ?? [])].filter((date) => date >= firstDelivery).sort()[0];
    if (!firstOptout || (funnelTo && firstOptout > funnelTo)) continue;
    if (firstOptout === firstDelivery) funnelSameDay++;
    else {
      funnelOptouts++;
      confirmedFunnelOptouts.set(code, firstOptout);
    }
  }
  // Build every primary chart from exactly the same confirmed-customer map
  // as the KPI. Unknown purchase information must not silently remove anyone.
  const ageCounts = new Map<string, { key: string; label: string; count: number; order: number }>();
  const funnelCohorts = new Map<string, { month: string; recipients: number; optedOut: number }>();
  for (const code of firstDeliveries.keys()) {
    const purchase = customers.get(code);
    const month = purchase?.firstMonth ?? "unknown";
    const cohort = funnelCohorts.get(month) ?? { month, recipients: 0, optedOut: 0 };
    cohort.recipients++;
    const optout = confirmedFunnelOptouts.get(code);
    if (optout) {
      cohort.optedOut++;
      let key: string, label: string, order: number;
      if (!purchase) { key = "no_purchase"; label = "購入データなし"; order = 1_000_001; }
      else if (!purchase.firstMonth) { key = "unknown_month"; label = "購入月不明"; order = 1_000_002; }
      else if (optout < `${purchase.firstMonth}-01`) { key = "before_purchase"; label = "購入前の解除"; order = 1_000_000; }
      else {
        const index = (Number(optout.slice(0, 4)) - Number(purchase.firstMonth.slice(0, 4))) * 12
          + Number(optout.slice(5, 7)) - Number(purchase.firstMonth.slice(5, 7)) + 1;
        key = `month_${index}`; label = `${index}ヶ月目`; order = index;
      }
      const age = ageCounts.get(key) ?? { key, label, count: 0, order };
      age.count++;
      ageCounts.set(key, age);
    }
    funnelCohorts.set(month, cohort);
  }
  const deliveryFunnel = {
    available: mail.available,
    from: funnelFrom, to: funnelTo,
    recipients: mail.available ? firstDeliveries.size : null,
    optedOut: mail.available ? funnelOptouts : null,
    sameDayUnknown: mail.available ? funnelSameDay : null,
    rate: mail.available && firstDeliveries.size ? funnelOptouts / firstDeliveries.size : null,
    purchaseAgeBreakdown: [...ageCounts.values()].sort((a, b) => a.order - b.order)
      .map(({ key, label, count }) => ({ key, label, count, share: funnelOptouts ? count / funnelOptouts : 0 })),
    purchaseCohorts: [...funnelCohorts.values()].sort((a, b) => a.month.localeCompare(b.month))
      .map((cohort) => ({ ...cohort, rate: cohort.recipients ? cohort.optedOut / cohort.recipients : null })),
  };

  let unmatchedOptoutCustomers = 0, unknownPurchaseMonthCustomers = 0, beforePurchaseOnlyCustomers = 0;
  const matched: LtvOptoutCustomer[] = [];
  for (const [customerCode, dates] of events) {
    const purchase = customers.get(customerCode);
    if (!purchase) { unmatchedOptoutCustomers++; continue; }
    if (!purchase.firstMonth) { unknownPurchaseMonthCustomers++; continue; }
    // Choose the first eligible event BEFORE applying filters, never a later re-opt-out.
    const optoutDate = [...dates].sort().find((date) => date >= `${purchase.firstMonth}-01`);
    if (!optoutDate) { beforePurchaseOnlyCustomers++; continue; }
    const first = purchase.firstMonth;
    const monthIndex = (Number(optoutDate.slice(0, 4)) - Number(first.slice(0, 4))) * 12
      + Number(optoutDate.slice(5, 7)) - Number(first.slice(5, 7)) + 1;
    const observed = mailByCustomer.get(customerCode) ?? [];
    const before = observed.filter((date) => date < optoutDate).length;
    const sameDay = observed.filter((date) => date === optoutDate).length;
    const inPeriod = mail.available && !!mail.from && !!mail.to && optoutDate >= mail.from && optoutDate <= mail.to;
    const mailStatus: LtvOptoutCustomer["mailStatus"] = !mail.available ? "unavailable"
      : !mail.from || !mail.to ? "no_matching_history"
      : !inPeriod ? "outside_period" : before > 0 ? "history_incomplete"
      : sameDay > 0 ? "same_day_only" : "no_matching_history";
    matched.push({
      customerCode, firstPurchaseMonth: first, optoutDate, monthIndex,
      subscriptionCount: purchase.subscriptions.size,
      // Absence of a matched event is not evidence of lifetime zero delivery.
      observedBeforeCount: mail.available && before > 0 ? before : null,
      sameDayCount: mail.available && (inPeriod || sameDay > 0) ? sameDay : null,
      cumulativeCount: null, mailStatus,
    });
  }
  const filtered = matched.filter((row) =>
    (!filters.monthFrom || row.firstPurchaseMonth >= filters.monthFrom) &&
    (!filters.monthTo || row.firstPurchaseMonth <= filters.monthTo) &&
    (!filters.optoutFrom || row.optoutDate >= filters.optoutFrom) &&
    (!filters.optoutTo || row.optoutDate <= filters.optoutTo) &&
    (!filters.customerCode || row.customerCode.includes(filters.customerCode.trim())),
  ).sort((a, b) => a.optoutDate.localeCompare(b.optoutDate) || a.customerCode.localeCompare(b.customerCode));
  const total = filtered.length;
  const monthCounts = new Map<number, number>();
  const mailCounts = new Map<number | null, number>();
  for (const row of filtered) {
    monthCounts.set(row.monthIndex, (monthCounts.get(row.monthIndex) ?? 0) + 1);
    mailCounts.set(row.observedBeforeCount, (mailCounts.get(row.observedBeforeCount) ?? 0) + 1);
  }
  const share = (count: number) => total ? count / total : 0;

  /**
   * 初回購入月コホート。**分母はその月に初めて買った顧客の全員**で、解除した人だけではない。
   * 下部の「初回配信月ごとのコホート」とは束ね方が違う（あちらはメルマガが初めて届いた月）。
   *
   * 分子は画面の絞り込みを通した解除顧客。分母は初回購入月の絞り込みだけを見る
   * （解除日で分母まで削ると、率が「その期間に解除した人の割合」に変わって読めなくなる）。
   */
  const cohortDenominator = new Map<string, number>();
  for (const [, purchase] of customers) {
    const month = purchase.firstMonth;
    if (!month) continue;
    if (filters.monthFrom && month < filters.monthFrom) continue;
    if (filters.monthTo && month > filters.monthTo) continue;
    cohortDenominator.set(month, (cohortDenominator.get(month) ?? 0) + 1);
  }
  const cohortOptouts = new Map<string, number[]>();
  for (const row of filtered) {
    const held = cohortOptouts.get(row.firstPurchaseMonth) ?? [];
    held.push(row.monthIndex);
    cohortOptouts.set(row.firstPurchaseMonth, held);
  }
  const median = (values: number[]) => {
    if (!values.length) return null;
    const sorted = [...values].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  const purchaseMonthCohorts = [...cohortDenominator.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([month, purchasers]) => {
      const indexes = cohortOptouts.get(month) ?? [];
      return {
        month,
        purchasers,
        optouts: indexes.length,
        rate: purchasers ? indexes.length / purchasers : null,
        medianMonthIndex: median(indexes),
        // 解除データの開始より前の月は、実際より率が低く出る（それ以前の解除が記録に無い）
        beforeOptoutData: !!optoutDates[0] && `${month}-31` < optoutDates[0],
      };
    });
  const pageSize = Math.min(100, Math.max(1, Math.trunc(filters.pageSize ?? 25)));
  const totalPages = Math.ceil(total / pageSize);
  const page = Math.min(Math.max(1, Math.trunc(filters.page ?? 1)), Math.max(1, totalPages));
  return {
    sources: {
      ...metadata, mailAvailable: mail.available, mailFrom: mail.from, mailTo: mail.to,
      optoutFrom: optoutDates[0] ?? null, optoutTo: optoutDates.at(-1) ?? null,
      mailRows: mail.rawRows, completedMailRows: mail.rows.length,
      excludedMailRows: mail.excludedRows, duplicateMailRows: mail.duplicateRows, invalidMailRows: mail.invalidRows,
      mailError: mail.error,
    },
    summary: {
      purchaseCustomers: customers.size, optoutCustomers: events.size, unmatchedOptoutCustomers,
      unknownPurchaseMonthCustomers, beforePurchaseOnlyCustomers, matchedCustomers: matched.length,
      analyzedCustomers: total, observedMailCustomers: filtered.filter((row) => row.observedBeforeCount !== null).length,
      cumulativeUnknownCustomers: total, sameDayMailCustomers: filtered.filter((row) => (row.sameDayCount ?? 0) > 0).length,
      deliveryTargetCustomers, deliveryTargetOptouts,
      deliveryTargetOptoutRate: deliveryTargetCustomers ? deliveryTargetOptouts / deliveryTargetCustomers : null,
    },
    deliveryFunnel,
    purchaseMonthCohorts,
    monthDistribution: [...monthCounts].sort(([a], [b]) => a - b)
      .map(([monthIndex, count]) => ({ monthIndex, count, share: share(count) })),
    mailDistribution: [...mailCounts].sort(([a], [b]) => a === null ? 1 : b === null ? -1 : a - b)
      .map(([observedCount, count]) => ({ observedCount, label: observedCount === null ? "判定不可" : `${observedCount}通（確認分）`, count, share: share(count) })),
    customers: filtered.slice((page - 1) * pageSize, page * pageSize), page, pageSize, totalPages,
    notes: [
      "顧客番号で結合し、顧客1人を1件として集計します。複数定期がある顧客は全経路データ内の最も早い初回購入月を使います。2026年以前を含む生涯初回購入とは限りません。",
      "初回購入月を1ヶ月目とする暦月差です。同じ月の解除は1ヶ月目、翌月は2ヶ月目です。初回月以降の最初の解除だけを選び、その後に絞り込みます。",
      "オプトアウト日は日次の状態変化から推定した日付で、操作日時ではありません。初回購入月と同月内の購入・解除の前後関係も不明です。",
      "月数分布・確認配信数分布の割合の分母は絞り込み後の購入照合済み解除顧客数です。これらの分布は未解除顧客を含む解除率ではありません。",
      "上部KPIは同一期間に配信完了したユニーク顧客を分母とし、その期間の初回配信以降で最初に確認された解除が翌日以降かつ期間内の顧客を分子にします。初回購入月を指定した場合だけ分母・分子をともに該当購入顧客へ限定します。同日の解除は前後不明のため分子に含めません。メールとの因果関係や、期間終了後の反応を表す値ではありません。",
      "メールは配信方法が「メール」かつ配信ステータス「完了」の記録だけを数えます。配信不可・スキップは除外します。受信箱への実到達を保証する値ではありません。",
      "確認通数は、確認できる配信履歴の開始から推定解除日の前日までの記録数で、購入後のみに限定していません。解除日当日の配信は前後不明のため別表示です。",
      "配信履歴は全期間・全シナリオの網羅性を確認できません。累計何通目かは全顧客で判定不可です。事前の配信記録が無い顧客も0通とは表示しません。",
      "購入データはLTVの保存済み全経路データ、配信実績はSupabaseに取り込んだMAの「配信対象者毎」CSV、解除履歴は元シートの読取スナップショットです。再取得はDBの購入データを更新しません。",
    ],
  };
}
