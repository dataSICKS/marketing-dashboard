import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetSameDayStepDeliveriesQueryKey,
  useGetSameDayStepDeliveries,
} from "@workspace/api-client-react";
import type {
  GetSameDayStepDeliveriesFollowupDays,
  GetSameDayStepDeliveriesParams,
  SameDayStepAnalysis,
  StepOutcomeMetrics,
  StepOutcomePeriod,
} from "@workspace/api-client-react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CalendarDays, RefreshCw } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import EfoDateRangePicker from "@/components/EfoDateRangePicker";
import { fromOptoutCalendarRange, toOptoutCalendarRange } from "@/lib/ltv-optout-date-range";
import { formatNumber } from "@/lib/format";

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };
const CYAN = "#61A9BD";
const AMBER = "#D97706";
const DEFAULT_FROM = "2026-07-01";
const DEFAULT_TO = "2026-08-31";
const FOLLOWUPS: GetSameDayStepDeliveriesFollowupDays[] = [1, 3, 7, 14];
const pct = (rate: number | null) => rate === null ? "未算出" : `${(rate * 100).toFixed(2)}%`;
const count = (value: number) => formatNumber(value);
const dateLabel = (value: string) => value.replaceAll("-", "/");
const periodLabel = (value: string) => value.length === 7
  ? `${value.slice(0, 4)}年${Number(value.slice(5, 7))}月`
  : dateLabel(value);

function Metric({ label, value, unit, hint, accent }: {
  label: string; value: string; unit: string; hint?: string; accent?: boolean;
}) {
  return <div className="min-w-0 rounded-xl bg-white px-3.5 py-3 md:px-4" style={CARD}>
    <div className="text-[11px] font-medium leading-4 text-gray-500">{label}</div>
    <div className="mt-1 flex items-baseline gap-1"><span className="text-xl font-bold tabular-nums md:text-2xl" style={{ color: accent ? AMBER : "#1A1A1A" }}>{value}</span><span className="text-[11px] text-gray-400">{unit}</span></div>
    {hint && <div className="mt-1 text-[10px] leading-4 text-gray-400">{hint}</div>}
  </div>;
}

function OutcomeTable({ rows, total, title, description, testId }: {
  rows: StepOutcomePeriod[]; total: StepOutcomeMetrics; title: string; description: string; testId: string;
}) {
  return <section className="min-w-0 overflow-hidden rounded-xl bg-white" style={CARD} data-testid={testId}>
    <div className="px-4 py-3 md:px-5"><h3 className="text-sm font-bold text-gray-900">{title}</h3><p className="mt-0.5 text-[11px] text-gray-500">{description}</p></div>
    {rows.length ? <div className="max-h-[360px] overflow-auto">
      <table className="w-full min-w-[580px] border-collapse text-xs">
        <thead className="sticky top-0 bg-[#F7F8F6] text-[10px] text-gray-500"><tr className="text-left">
          <th className="px-4 py-2 font-medium">期間</th><th className="px-2 py-2 text-right font-medium">対象配信機会（人回）</th><th className="px-2 py-2 text-right font-medium">実人数（参考）</th><th className="px-2 py-2 text-right font-medium">解除人数</th><th className="px-4 py-2 text-right font-medium">解除率</th>
        </tr></thead>
        <tbody>{rows.map(({ period, metrics }) => <tr key={period} className="border-t border-gray-100">
          <th className="whitespace-nowrap px-4 py-2.5 text-left font-medium text-gray-700">{periodLabel(period)}</th>
          <td className="px-2 py-2.5 text-right tabular-nums">{count(metrics.opportunities)}</td><td className="px-2 py-2.5 text-right tabular-nums text-gray-500">{count(metrics.customers)}</td><td className="px-2 py-2.5 text-right tabular-nums">{count(metrics.optouts)}</td><td className="px-4 py-2.5 text-right font-semibold tabular-nums">{pct(metrics.rate)}</td>
        </tr>)}</tbody>
        <tfoot className="border-t border-gray-200 bg-[#F7F8F6] font-semibold text-gray-800"><tr>
          <th className="px-4 py-2.5 text-left">合計</th><td className="px-2 py-2.5 text-right tabular-nums">{count(total.opportunities)}</td><td className="px-2 py-2.5 text-right tabular-nums">{count(total.customers)}</td><td className="px-2 py-2.5 text-right tabular-nums">{count(total.optouts)}</td><td className="px-4 py-2.5 text-right tabular-nums">{pct(total.rate)}</td>
        </tr></tfoot>
      </table>
    </div> : <div className="px-4 pb-4"><Empty text="この期間に対象の観測データはありません。" /></div>}
  </section>;
}

function SummaryTable({ data }: { data: SameDayStepAnalysis }) {
  const rows = data.outcomes.bySendCount;
  return <section className="min-w-0 overflow-hidden rounded-xl bg-white" style={CARD} data-testid="same-day-outcome-send-count">
    <div className="px-4 py-3 md:px-5">
      <h3 className="text-sm font-bold text-gray-900">同日配信通数別：解除率</h3>
      <p className="mt-0.5 text-[11px] leading-5 text-gray-500">集計前 − 除外 ＝ 比較対象。解除人数 ÷ 比較対象の配信機会（人回）で解除率を算出します。通数は追跡開始日の1日分で、追跡中の追加配信は制御していません。</p>
    </div>
    {rows.length ? <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-xs" data-testid="same-day-outcome-table">
        <thead className="bg-[#F7F8F6] text-[10px] text-gray-500"><tr className="text-left">
          <th className="px-4 py-2 font-medium">同日配信群</th><th className="px-2 py-2 text-right font-medium">配信機会（集計前）</th><th className="px-2 py-2 text-right font-medium">除外</th><th className="px-2 py-2 text-right font-medium">対象配信機会（人回）</th><th className="px-2 py-2 text-right font-medium">実人数（参考）</th><th className="px-2 py-2 text-right font-medium">解除人数</th><th className="px-4 py-2 text-right font-medium">解除率</th>
        </tr></thead>
        <tbody>{rows.map((row) => <tr key={row.key} className="border-t border-gray-100" data-testid={`same-day-outcome-${row.key}`}>
          <th className="px-4 py-2.5 text-left font-medium text-gray-700">{row.label}</th>
          <td className="px-2 py-2.5 text-right tabular-nums text-gray-500">{count(row.candidateOpportunities)}</td><td className="px-2 py-2.5 text-right tabular-nums text-gray-500">{count(row.excludedOpportunities)}</td>
          <td className="px-2 py-2.5 text-right tabular-nums">{count(row.metrics.opportunities)}</td><td className="px-2 py-2.5 text-right tabular-nums text-gray-500">{count(row.metrics.customers)}</td><td className="px-2 py-2.5 text-right tabular-nums">{count(row.metrics.optouts)}</td><td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${row.metrics.rate === null ? "text-gray-400" : "text-amber-800"}`}>{pct(row.metrics.rate)}</td>
        </tr>)}</tbody>
        <tfoot className="border-t border-gray-200 bg-[#F7F8F6] font-semibold text-gray-800"><tr>
          <th className="px-4 py-2.5 text-left">合計</th>
          <td className="px-2 py-2.5 text-right tabular-nums">{count(rows.reduce((n, r) => n + r.candidateOpportunities, 0))}</td>
          <td className="px-2 py-2.5 text-right tabular-nums">{count(rows.reduce((n, r) => n + r.excludedOpportunities, 0))}</td>
          <td className="px-2 py-2.5 text-right tabular-nums">{count(data.outcomes.summary.opportunities)}</td>
          <td className="px-2 py-2.5 text-right tabular-nums">{count(data.outcomes.summary.customers)}</td>
          <td className="px-2 py-2.5 text-right tabular-nums">{count(data.outcomes.summary.optouts)}</td>
          <td className="px-4 py-2.5 text-right tabular-nums">{pct(data.outcomes.summary.rate)}</td>
        </tr></tfoot>
      </table>
    </div> : <div className="px-4 pb-4"><Empty text="通数別の結果がありません。配信履歴の取得状態を確認してください。" /></div>}
  </section>;
}

function RateTooltip({ active, payload }: {
  active?: boolean; payload?: Array<{ payload: { label: string; metrics: StepOutcomeMetrics } }>;
}) {
  if (!active || !payload?.length) return null;
  const { label, metrics } = payload[0].payload;
  return <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-sm">
    <div className="font-semibold text-gray-800">{label}</div>
    <div className="mt-1 leading-5 text-gray-600">解除率：{pct(metrics.rate)}<br />解除 {count(metrics.optouts)} 人 ／ 配信機会 {count(metrics.opportunities)} 人回<br />実人数 {count(metrics.customers)} 人（参考）</div>
  </div>;
}

function DeliveryComparison({ data }: { data: SameDayStepAnalysis }) {
  const single = data.outcomes.bySendCount.find((row) => row.key === "single");
  const multiple = data.outcomes.bySendCount.filter((row) => row.key.startsWith("multi_"));
  const opportunities = multiple.reduce((n, row) => n + row.metrics.opportunities, 0);
  const optouts = multiple.reduce((n, row) => n + row.metrics.optouts, 0);
  const candidates = multiple.reduce((n, row) => n + row.candidateOpportunities, 0);
  return <div className="space-y-2" data-testid="same-day-rate-comparison">
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <Metric label={`1通の配信後${data.outcomes.windowDays}日以内の解除率`}
        value={pct(single?.metrics.rate ?? null)} unit=""
        hint={`解除 ${count(single?.metrics.optouts ?? 0)} 人 ÷ 対象 ${count(single?.metrics.opportunities ?? 0)} 人回`} />
      <Metric label={`同日複数ステップ配信後${data.outcomes.windowDays}日以内の解除率`}
        value={pct(opportunities ? optouts / opportunities : null)} unit="" accent
        hint={`解除 ${count(optouts)} 人 ÷ 対象 ${count(opportunities)} 人回 ／ 発生 ${count(candidates)} 人日から ${count(candidates - opportunities)} 件を除外`} />
    </div>
    <p className="text-[11px] leading-5 text-gray-500">
      全群の比較対象：{count(data.outcomes.summary.opportunities)} 人回 ／ 実人数 {count(data.outcomes.summary.customers)} 人 ／ 解除 {count(data.outcomes.summary.optouts)} 人。
      実人数は重複を除くため、群ごとの人数を足した値とは異なります。
    </p>
  </div>;
}

function RawVolumeReference({ data }: { data: SameDayStepAnalysis }) {
  return <details className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3" data-testid="same-day-raw-reference">
    <summary className="cursor-pointer text-xs font-semibold text-gray-600">参考：従来の同日配信ボリューム集計を表示</summary>
    <div className="mt-3 space-y-3 text-xs text-gray-600">
      <p>以下は配信量の記述統計であり、解除率ではありません。母数や解除結果との比較には使いません。</p>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <div className="rounded-lg bg-white p-3">受信顧客 <strong className="block text-base text-gray-900">{count(data.summary.recipientCustomers)} 人</strong></div>
        <div className="rounded-lg bg-white p-3">複数ステップ顧客 <strong className="block text-base text-gray-900">{count(data.summary.affectedCustomers)} 人</strong></div>
        <div className="rounded-lg bg-white p-3">該当人日 <strong className="block text-base text-gray-900">{count(data.summary.affectedCustomerDays)} 人日</strong></div>
        <div className="rounded-lg bg-white p-3">該当メール <strong className="block text-base text-gray-900">{count(data.summary.affectedDeliveries)} 通</strong></div>
      </div>
      {data.distribution.length > 0 && <div className="overflow-x-auto rounded-lg bg-white">
        <table className="w-full min-w-[360px] text-xs" data-testid="same-day-raw-distribution">
          <thead className="bg-[#F7F8F6] text-gray-500"><tr><th className="px-3 py-2 text-left">同日通数</th><th className="px-3 py-2 text-right">人日</th><th className="px-3 py-2 text-right">メール通数</th></tr></thead>
          <tbody>{data.distribution.map((row) => <tr key={row.sendCount} className="border-t border-gray-100"><th className="px-3 py-2 text-left font-medium">{row.sendCount}通</th><td className="px-3 py-2 text-right tabular-nums">{count(row.customerDays)}</td><td className="px-3 py-2 text-right tabular-nums">{count(row.deliveries)}</td></tr>)}</tbody>
        </table>
      </div>}
      <RawPeriodTable rows={data.monthly} title="月別の配信量（旧集計）" testId="same-day-raw-monthly" />
      <RawPeriodTable rows={data.daily} title="日別の配信量（旧集計）" testId="same-day-raw-daily" />
    </div>
  </details>;
}

function RawPeriodTable({ rows, title, testId }: {
  rows: SameDayStepAnalysis["monthly"]; title: string; testId: string;
}) {
  return <section className="overflow-hidden rounded-lg bg-white" data-testid={testId}>
    <h4 className="px-3 py-2 font-semibold text-gray-700">{title}</h4>
    {rows.length ? <div className="max-h-64 overflow-auto">
      <table className="w-full min-w-[560px] text-[11px]">
        <thead className="sticky top-0 bg-[#F7F8F6] text-gray-500"><tr>
          <th className="px-3 py-2 text-left font-medium">期間</th><th className="px-2 py-2 text-right font-medium">受信顧客</th><th className="px-2 py-2 text-right font-medium">複数配信顧客</th><th className="px-2 py-2 text-right font-medium">該当人日</th><th className="px-2 py-2 text-right font-medium">該当メール</th><th className="px-3 py-2 text-right font-medium">最多通数</th>
        </tr></thead>
        <tbody>{rows.map(({ period, metrics }) => <tr key={period} className="border-t border-gray-100">
          <th className="px-3 py-2 text-left font-medium">{periodLabel(period)}</th><td className="px-2 py-2 text-right tabular-nums">{count(metrics.recipientCustomers)}</td><td className="px-2 py-2 text-right tabular-nums">{count(metrics.affectedCustomers)}</td><td className="px-2 py-2 text-right tabular-nums">{count(metrics.affectedCustomerDays)}</td><td className="px-2 py-2 text-right tabular-nums">{count(metrics.affectedDeliveries)}</td><td className="px-3 py-2 text-right tabular-nums">{count(metrics.maxPerCustomer)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <div className="px-3 pb-3 text-gray-400">データなし</div>}
  </section>;
}

export function SameDayStepDeliveries({ active = true }: { active?: boolean }) {
  const queryClient = useQueryClient();
  const [range, setRange] = useState<{ from: string; to: string } | null>({ from: DEFAULT_FROM, to: DEFAULT_TO });
  const [followupDays, setFollowupDays] = useState<GetSameDayStepDeliveriesFollowupDays>(7);
  const params: GetSameDayStepDeliveriesParams = {
    ...(range?.from ? { from: range.from } : {}),
    ...(range?.to ? { to: range.to } : {}),
    followupDays,
  };
  const query = useGetSameDayStepDeliveries(params, {
    query: {
      queryKey: getGetSameDayStepDeliveriesQueryKey(params),
      enabled: active,
      staleTime: 60_000,
      refetchInterval: 300_000,
    },
  });
  const data = query.data;
  const setPreset = (from: string | null, to: string | null) => setRange(from && to ? { from, to } : null);
  const controls = [
    { label: "7月", from: "2026-07-01", to: "2026-07-31" },
    { label: "8月", from: "2026-08-01", to: "2026-08-31" },
    { label: "7–8月", from: DEFAULT_FROM, to: DEFAULT_TO },
    { label: "全履歴", from: null, to: null },
  ];

  return <section className="flex flex-col gap-3.5 md:gap-4" data-testid="same-day-step-deliveries">
    <div className="rounded-xl border-l-4 border-amber-500 bg-white px-4 py-3 md:px-5" style={CARD}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-bold text-gray-900">同日複数配信のあと、解除率はどう違うか</h2>
        <span className="inline-flex rounded-md border border-gray-200 bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">他タブの条件は対象外</span>
      </div>
      <p className="mt-1 text-xs leading-5 text-gray-600">同じ日に届いたステップ配信の通数群ごとに、解除までの結果を同じ長さの観測窓で比べます。ここに表示するのは解除との関連であり、メールの因果効果ではありません。</p>
    </div>

    <div className="flex flex-col gap-3 rounded-xl bg-white p-3.5 md:flex-row md:items-end md:justify-between md:px-4" style={CARD}>
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-gray-500"><CalendarDays size={13} /> 配信期間（両端を含む）</div>
        <div className="max-w-xl"><EfoDateRangePicker ariaLabel="同日複数ステップの配信期間" accentColor={AMBER}
          value={range ? toOptoutCalendarRange(range.from, range.to) : null}
          onChange={(picked) => { const converted = fromOptoutCalendarRange(picked); setRange(converted.from && converted.to ? converted : null); }} /></div>
      </div>
      <div className="flex flex-wrap gap-1.5" aria-label="配信期間のクイック選択">
        {controls.map((item) => {
          const isActive = range ? item.from === range.from && item.to === range.to : item.from === null && item.to === null;
          return <button key={item.label} type="button" onClick={() => setPreset(item.from, item.to)}
            className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${isActive ? "border-amber-700 bg-amber-700 text-white" : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"}`}
            aria-pressed={isActive} data-testid={`button-same-day-range-${item.label === "7–8月" ? "both" : item.label === "全履歴" ? "all" : item.label === "7月" ? "july" : "august"}`}>{item.label}</button>;
        })}
      </div>
      <label className="flex shrink-0 flex-col gap-1 text-[11px] font-medium text-gray-500">
        解除を観測する期間
        <select value={followupDays} onChange={(event) => setFollowupDays(Number(event.target.value) as GetSameDayStepDeliveriesFollowupDays)}
          className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs text-gray-800" data-testid="select-same-day-followup">
          {FOLLOWUPS.map((days) => <option key={days} value={days}>{days}日以内（翌日から）</option>)}
        </select>
      </label>
    </div>

    {query.isLoading && !data ? <div className="flex flex-col gap-3" data-testid="same-day-loading" aria-busy="true">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[78px] w-full rounded-xl" />)}</div><Skeleton className="h-72 w-full rounded-xl" /><Skeleton className="h-56 w-full rounded-xl" />
    </div> : query.isError || !data ? <div className="rounded-xl bg-white p-8 text-center text-sm text-red-600" role="alert" style={CARD} data-testid="same-day-error">
      <div className="flex items-center justify-center gap-2"><AlertTriangle size={15} /> 解除アウトカムの集計を取得できませんでした。</div>
      {query.error?.data?.error && <div className="mt-1 break-all text-xs">{query.error.data.error}</div>}
      <button type="button" className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50" onClick={() => query.refetch()} data-testid="button-retry-same-day"><RefreshCw size={12} /> 再読み込み</button>
    </div> : <div className={`flex flex-col gap-3.5 transition-opacity md:gap-4 ${query.isFetching ? "opacity-70" : ""}`} aria-busy={query.isFetching} data-testid="same-day-results">
      {query.isFetching && <div className="text-[11px] text-amber-800" role="status">条件を更新中です。表示中の値は直前に取得した条件の結果です。</div>}
      <div className="flex flex-wrap justify-between gap-2 text-[10px] text-gray-500" data-testid="same-day-applied-range">
        <span>配信日：{data.from ? dateLabel(data.from) : "履歴の開始"} 〜 {data.to ? dateLabel(data.to) : "履歴の最新日"} ／ 観測窓：翌日から{data.outcomes.windowDays}日</span>
        <span>観測履歴：{data.outcomes.observationFrom ? dateLabel(data.outcomes.observationFrom) : "不明"} 〜 {data.outcomes.observationTo ? dateLabel(data.outcomes.observationTo) : "不明"}</span>
      </div>

      <section aria-label="解除アウトカムの概要" data-testid="same-day-outcome-kpis">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
          <strong className="text-gray-700">解除率の比較対象：</strong>必要な追跡日数が揃い、同じ顧客を重複追跡しない配信機会
          <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800">人回ベース</span>
        </div>
        <DeliveryComparison data={data} />
      </section>

      <SummaryTable data={data} />

      <section className="grid grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1.3fr)_minmax(340px,0.9fr)]">
        <section className="min-w-0 rounded-xl bg-white p-4 md:p-5" style={CARD} data-testid="same-day-outcome-chart">
          <h3 className="text-sm font-bold text-gray-900">同日通数群ごとの解除率</h3>
          <p className="mt-0.5 text-[11px] leading-5 text-gray-500">横棒の比較は対象配信機会あたりの解除率。分母が0の群は未算出として表示します。</p>
          {data.outcomes.bySendCount.length ? <div className="mt-2 h-[300px] min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.outcomes.bySendCount} layout="vertical" margin={{ top: 4, right: 42, left: 4, bottom: 4 }}>
                <CartesianGrid stroke="#F1F2F0" horizontal={false} />
                <XAxis type="number" domain={[0, "auto"]} tickFormatter={(value: number) => `${value}%`} tick={{ fill: "#73766F", fontSize: 10 }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="label" width={105} tick={{ fill: "#494B46", fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip content={<RateTooltip />} />
                <Bar dataKey={(row: { metrics: StepOutcomeMetrics }) => row.metrics.rate === null ? null : row.metrics.rate * 100} name="解除率" fill={CYAN} radius={[0, 3, 3, 0]} maxBarSize={24}>
                  {data.outcomes.bySendCount.map((row) => <Cell key={row.key} fill={row.metrics.rate === null ? "#C8CAC5" : row.key === "single" ? "#8BAE9D" : CYAN} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div> : <Empty text="通数別のアウトカムデータはありません。" />}
        </section>
        <section className="min-w-0 rounded-xl bg-white p-4 md:p-5" style={CARD} data-testid="same-day-exclusions">
          <h3 className="text-sm font-bold text-gray-900">対象外になった記録</h3>
          <p className="mt-0.5 text-[11px] leading-5 text-gray-500">理由ごとの除外件数です。配信機会の解除率分母には含めません。</p>
          <dl className="mt-3 divide-y divide-gray-100 text-xs">
            {[
              ["overlapping", "前の観測窓と重なる配信日"],
              ["alreadyOptedOut", "配信日までに解除済み"],
              ["sameDayUnknown", "同日配信・解除で順序不明"],
              ["immature", `${data.outcomes.windowDays}日分を観測できない`],
              ["beforeObservation", "記録開始より前の配信日"],
            ].map(([key, label]) => <div key={key} className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-gray-600">{label}</dt><dd className="shrink-0 font-semibold tabular-nums text-gray-900">{count(data.outcomes.excluded[key as keyof typeof data.outcomes.excluded])} 件</dd>
            </div>)}
          </dl>
        </section>
      </section>

      <OutcomeTable rows={data.outcomes.daily} total={data.outcomes.summary} title="配信日別の解除結果" description="対象配信機会と解除人数の合計は、このタブ上部の集計と一致します。実人数のみ、日をまたぐ重複を除いた人数です。" testId="same-day-outcome-daily" />
      <OutcomeTable rows={data.outcomes.monthly} total={data.outcomes.summary} title="配信月別の解除結果" description="同じ比較対象を配信月で分解。対象配信機会・解除人数は合算できますが、実人数は月をまたぐ重複を除いて集計します。" testId="same-day-outcome-monthly" />

      <div className="rounded-xl border border-amber-100 bg-amber-50/70 px-4 py-3 text-[11px] leading-5 text-gray-600" data-testid="same-day-outcome-definitions">
        <div className="font-semibold text-gray-800">読み方と観測上の注意</div>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          <li>配信機会（人回）は、顧客ごとの配信日を起点に選択した日数だけ追跡した単位です。次の日から観測し、同じ顧客の観測窓は重なりません。前の窓が終わってから次の機会に入ります。</li>
          <li>解除率＝解除人数 ÷ 配信機会（人回）。実人数はグループ内の参考値であり、グループ間で足し合わせられません。</li>
          <li>次の日からの追跡は選択した配信期間の終了後まで続くことがあります。観測記録の範囲内で全日数が確認できた機会のみ対象です。</li>
          <li>観測範囲は記録された履歴から保守的に定めています。CSVが完全である証明ではありません。</li>
          <li>通数群は配信対象やシナリオ構成が異なる可能性のある観察比較です。差をメールの因果効果とは解釈できません。</li>
        </ul>
      </div>
      <RawVolumeReference data={data} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-gray-400" data-testid="same-day-source-status">
        <span>集計取得：{new Date(data.fetchedAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", hour12: false })}（日本時間）</span>
        <button type="button" onClick={() => queryClient.invalidateQueries({ queryKey: getGetSameDayStepDeliveriesQueryKey() })}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-gray-500 hover:bg-white hover:text-gray-800" data-testid="button-refresh-same-day"><RefreshCw size={11} /> 更新</button>
      </div>
    </div>}
  </section>;
}

function Empty({ text }: { text: string }) {
  return <div className="flex min-h-28 items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50/70 px-4 text-center text-xs text-gray-400">{text}</div>;
}
