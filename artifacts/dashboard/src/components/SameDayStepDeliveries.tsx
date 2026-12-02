import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetSameDayStepDeliveriesQueryKey,
  useGetSameDayStepDeliveries,
} from "@workspace/api-client-react";
import type {
  GetSameDayStepDeliveriesParams,
  SameDayStepAnalysis,
  SameDayStepMetrics,
} from "@workspace/api-client-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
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
type ChartMeasure = "customers" | "deliveries";

function prettyDate(iso: string) {
  const [year, month, day] = iso.split("-");
  return `${year}/${month}/${day}`;
}

function monthLabel(iso: string) {
  const [year, month] = iso.split("-");
  return `${year}年${Number(month)}月`;
}

function Stamp({ value }: { value: string }) {
  return <>{new Date(value).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", hour12: false })}（日本時間）</>;
}

function Metric({ label, value, unit, hint, accent }: {
  label: string; value: number; unit: string; hint?: string; accent?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-xl bg-white px-3.5 py-3 md:px-4" style={CARD}>
      <div className="text-[11px] font-medium leading-4 text-gray-500">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="text-xl font-bold tabular-nums md:text-2xl" style={{ color: accent ? AMBER : "#1A1A1A" }}>{formatNumber(value)}</span>
        <span className="text-[11px] text-gray-400">{unit}</span>
      </div>
      {hint && <div className="mt-1 text-[10px] leading-4 text-gray-400">{hint}</div>}
    </div>
  );
}

function DailyTooltip({ active, payload, measure }: {
  active?: boolean;
  payload?: Array<{ payload: { period: string; metrics: SameDayStepMetrics } }>;
  measure: ChartMeasure;
}) {
  if (!active || !payload?.length) return null;
  const { period, metrics } = payload[0].payload;
  const count = measure === "customers" ? metrics.affectedCustomers : metrics.affectedDeliveries;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-sm">
      <div className="font-semibold text-gray-800">{prettyDate(period)}</div>
      <div className="mt-1 tabular-nums text-gray-600">
        {formatNumber(count)} {measure === "customers" ? "人" : "通"}
        {measure === "customers" && <span className="ml-1 text-gray-400">（この日のユニーク顧客数）</span>}
      </div>
    </div>
  );
}

function DistributionTooltip({ active, payload }: {
  active?: boolean;
  payload?: Array<{ payload: { sendCount: number; customerDays: number; deliveries: number } }>;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-sm">
      <div className="font-semibold text-gray-800">同日{row.sendCount}通</div>
      <div className="mt-1 text-gray-600">{formatNumber(row.customerDays)} 人日 ／ 対象メール {formatNumber(row.deliveries)} 通</div>
    </div>
  );
}

function SummaryTable({ data }: { data: SameDayStepAnalysis }) {
  const rows = data.monthly;
  return (
    <section className="min-w-0 rounded-xl bg-white p-4 md:p-5" style={CARD} data-testid="same-day-monthly">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-gray-900">月別集計</h3>
          <p className="mt-0.5 text-[11px] text-gray-500">選択期間内の全月。日別値の合算ではなく対象月の集計です。</p>
        </div>
        <span className="text-[10px] text-gray-400">単位：人／人日／通</span>
      </div>
      {rows.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-y border-gray-100 text-[10px] font-medium text-gray-500">
                <th className="py-2 pr-3">対象月</th>
                <th className="px-2 py-2 text-right">受信顧客</th>
                <th className="px-2 py-2 text-right">複数ステップ顧客</th>
                <th className="px-2 py-2 text-right">該当人日</th>
                <th className="px-2 py-2 text-right">該当メール</th>
                <th className="px-2 py-2 text-right">複数シナリオ人日</th>
                <th className="pl-2 py-2 text-right">最多通数</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ period, metrics }) => (
                <tr key={period} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/70" data-testid={`same-day-month-${period}`}>
                  <th className="whitespace-nowrap py-2.5 pr-3 font-semibold text-gray-700">{monthLabel(period)}</th>
                  <td className="px-2 py-2.5 text-right tabular-nums text-gray-600">{formatNumber(metrics.recipientCustomers)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-gray-700">{formatNumber(metrics.affectedCustomers)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums font-semibold text-gray-800">{formatNumber(metrics.affectedCustomerDays)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-gray-700">{formatNumber(metrics.affectedDeliveries)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-gray-600">{formatNumber(metrics.crossScenarioCustomerDays)}</td>
                  <td className="pl-2 py-2.5 text-right tabular-nums text-gray-600">{formatNumber(metrics.maxPerCustomer)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <EmptyInline text="この期間に月別データはありません。" />}
    </section>
  );
}

export function SameDayStepDeliveries({ active = true }: { active?: boolean }) {
  const queryClient = useQueryClient();
  const [range, setRange] = useState<{ from: string; to: string } | null>({ from: DEFAULT_FROM, to: DEFAULT_TO });
  const [measure, setMeasure] = useState<ChartMeasure>("customers");
  const params: GetSameDayStepDeliveriesParams = {
    ...(range?.from ? { from: range.from } : {}),
    ...(range?.to ? { to: range.to } : {}),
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

  return (
    <section className="flex flex-col gap-3.5 md:gap-4" data-testid="same-day-step-deliveries">
      <div className="rounded-xl border-l-4 border-amber-500 bg-white px-4 py-3 md:px-5" style={CARD}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold text-gray-900">同日に複数のステップメールが届いた日</h2>
          <span className="inline-flex rounded-md border border-gray-200 bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">他のタブの条件は対象外</span>
          <span className="inline-flex rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">専用の配信期間を反映</span>
        </div>
        <p className="mt-1 text-xs leading-5 text-gray-600">
          完了したステップメールの履歴から、同じ顧客が同じ日に異なるステップ（ノード）を2つ以上受信した組を集計します。解除顧客・購入顧客には限定しません。
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-xl bg-white p-3.5 md:flex-row md:items-end md:justify-between md:px-4" style={CARD}>
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-gray-500"><CalendarDays size={13} /> 配信期間（両端を含む）</div>
          <div className="max-w-xl">
            <EfoDateRangePicker
              ariaLabel="同日複数ステップの配信期間"
              accentColor={AMBER}
              value={range ? toOptoutCalendarRange(range.from, range.to) : null}
              onChange={(picked) => {
                const converted = fromOptoutCalendarRange(picked);
                setRange(converted.from && converted.to ? converted : null);
              }}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5" aria-label="配信期間のクイック選択">
          {controls.map((item) => {
            const active = range
              ? item.from === range.from && item.to === range.to
              : item.from === null && item.to === null;
            return (
              <button key={item.label} type="button" onClick={() => setPreset(item.from, item.to)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                  active ? "border-amber-700 bg-amber-700 text-white" : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                }`}
                aria-pressed={active} data-testid={`button-same-day-range-${item.label === "7–8月" ? "both" : item.label === "全履歴" ? "all" : item.label === "7月" ? "july" : "august"}`}>
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {query.isLoading && !data ? (
        <div className="flex flex-col gap-3" data-testid="same-day-loading" aria-busy="true">
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[78px] w-full rounded-xl" />)}</div>
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      ) : query.isError || !data ? (
        <div className="rounded-xl bg-white p-8 text-center text-sm text-red-600" role="alert" style={CARD} data-testid="same-day-error">
          <div className="flex items-center justify-center gap-2"><AlertTriangle size={15} /> 同日配信の集計を取得できませんでした。</div>
          {query.error?.data?.error && <div className="mt-1 break-all text-xs">{query.error.data.error}</div>}
          <button type="button" className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50"
            onClick={() => query.refetch()} data-testid="button-retry-same-day"><RefreshCw size={12} /> 再読み込み</button>
        </div>
      ) : (
        <div className={`flex flex-col gap-3.5 transition-opacity md:gap-4 ${query.isFetching ? "opacity-70" : ""}`} aria-busy={query.isFetching} data-testid="same-day-results">
          {query.isFetching && <div className="text-[11px] text-amber-800" role="status">条件を更新中です。表示中の値は直前に取得した条件の結果です。</div>}
          <div className="text-[10px] text-gray-500" data-testid="same-day-applied-range">
            集計対象：{data.from ? prettyDate(data.from) : "履歴の開始"} 〜 {data.to ? prettyDate(data.to) : "履歴の最新日"}
          </div>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" data-testid="same-day-kpis">
            <Metric label="期間内の受信顧客" value={data.summary.recipientCustomers} unit="人" hint="ステップ配信を1通以上受信" />
            <Metric label="複数ステップを受信した顧客" value={data.summary.affectedCustomers} unit="人" hint="期間内のユニーク顧客" accent />
            <Metric label="該当する顧客日" value={data.summary.affectedCustomerDays} unit="人日" hint="顧客 × 日の組数。ユニーク人数ではない" />
            <Metric label="該当するメール" value={data.summary.affectedDeliveries} unit="通" hint={`最多 ${formatNumber(data.summary.maxPerCustomer)} 通／人日`} />
          </div>

          <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,0.9fr)]">
            <section className="min-w-0 rounded-xl bg-white p-4 md:p-5" style={CARD} data-testid="same-day-daily-chart">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-gray-900">日別の発生推移</h3>
                  <p className="mt-0.5 text-[11px] text-gray-500">ゼロ件の日も含む全日。顧客数は日ごとの値で、期間内のユニーク人数とは異なります。</p>
                  <p className="mt-1 text-[10px] text-gray-500">横軸：配信日 ／ 縦軸：{measure === "customers" ? "顧客数（人）" : "メール通数（通）"}</p>
                </div>
                <div className="inline-flex rounded-lg border border-gray-200 p-0.5" aria-label="日別グラフの単位">
                  <button type="button" onClick={() => setMeasure("customers")} aria-pressed={measure === "customers"} data-testid="button-same-day-measure-customers"
                    className={`rounded-md px-2.5 py-1 text-[10px] ${measure === "customers" ? "bg-gray-800 text-white" : "text-gray-600 hover:bg-gray-50"}`}>顧客数</button>
                  <button type="button" onClick={() => setMeasure("deliveries")} aria-pressed={measure === "deliveries"} data-testid="button-same-day-measure-deliveries"
                    className={`rounded-md px-2.5 py-1 text-[10px] ${measure === "deliveries" ? "bg-gray-800 text-white" : "text-gray-600 hover:bg-gray-50"}`}>メール通数</button>
                </div>
              </div>
              {data.daily.length ? (
                <div className="mt-3 h-[250px] min-w-0 md:h-[280px]">
                  <ResponsiveContainer width="100%" height="100%" debounce={0}>
                    <BarChart data={data.daily} margin={{ top: 8, right: 8, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" vertical={false} />
                      <XAxis dataKey="period" stroke="#D1D5DB" tick={{ fill: "#6B7280" }} fontSize={9} tickLine={false} axisLine={false} interval="preserveStartEnd"
                        tickFormatter={(value: string) => `${Number(value.slice(5, 7))}/${Number(value.slice(8, 10))}`} />
                      <YAxis allowDecimals={false} domain={[0, "auto"]} stroke="#D1D5DB" tick={{ fill: "#6B7280" }} fontSize={10} tickLine={false} axisLine={false} width={42} tickFormatter={(value: number) => formatNumber(value)} />
                      <Tooltip content={<DailyTooltip measure={measure} />} cursor={{ fill: "rgba(0,0,0,0.04)" }} isAnimationActive={false} />
                      <Bar dataKey={measure === "customers" ? "metrics.affectedCustomers" : "metrics.affectedDeliveries"}
                        name={measure === "customers" ? "複数ステップ顧客" : "該当メール"} fill={CYAN} maxBarSize={22} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyInline text="選択期間に表示できる日別データはありません。" />}
            </section>

            <section className="min-w-0 rounded-xl bg-white p-4 md:p-5" style={CARD} data-testid="same-day-distribution-chart">
              <h3 className="text-sm font-bold text-gray-900">同日受信通数の分布</h3>
              <p className="mt-0.5 text-[11px] leading-4 text-gray-500">複数ステップが届いた顧客日を、同日に届いた通数ごとに表示。</p>
              <p className="mt-1 text-[10px] text-gray-500">横軸：延べ人数（人日）</p>
              {data.distribution.length ? (
                <>
                  <div className="mt-3 min-w-0 overflow-x-auto">
                    <div style={{ height: Math.max(220, Math.min(520, data.distribution.length * 32 + 36)), minWidth: data.distribution.length > 12 ? Math.max(360, data.distribution.length * 28 + 90) : undefined }}>
                      <ResponsiveContainer width="100%" height="100%" debounce={0}>
                        <BarChart data={data.distribution} layout="vertical" margin={{ top: 2, right: 14, left: 2, bottom: 2 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" horizontal={false} />
                          <XAxis type="number" allowDecimals={false} stroke="#D1D5DB" tick={{ fill: "#6B7280" }} fontSize={9} tickLine={false} axisLine={false} tickFormatter={(value: number) => formatNumber(value)} />
                          <YAxis type="category" dataKey="sendCount" width={54} stroke="#D1D5DB" tick={{ fill: "#6B7280" }} fontSize={10} tickLine={false} axisLine={false}
                            tickFormatter={(value: number) => `${value}通`} />
                          <Tooltip content={<DistributionTooltip />} cursor={{ fill: "rgba(0,0,0,0.04)" }} isAnimationActive={false} />
                          <Bar dataKey="customerDays" name="顧客日数" fill={CYAN} maxBarSize={20} radius={[0, 3, 3, 0]} isAnimationActive={false} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  <div className="mt-2 max-h-40 overflow-auto rounded-lg border border-gray-100">
                    <table className="w-full border-collapse text-[10px]" data-testid="same-day-distribution-table">
                      <thead className="sticky top-0 bg-gray-50 text-gray-500">
                        <tr className="border-b border-gray-100">
                          <th className="px-2.5 py-1.5 text-left font-medium">同日通数</th>
                          <th className="px-2 py-1.5 text-right font-medium">人日</th>
                          <th className="px-2.5 py-1.5 text-right font-medium">メール通数</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.distribution.map((row) => (
                          <tr key={row.sendCount} className="border-b border-gray-50 last:border-0">
                            <th className="px-2.5 py-1.5 text-left font-medium text-gray-700">{formatNumber(row.sendCount)}通</th>
                            <td className="px-2 py-1.5 text-right tabular-nums text-gray-600">{formatNumber(row.customerDays)}</td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums text-gray-600">{formatNumber(row.deliveries)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : <EmptyInline text="複数ステップ受信の記録はありません。" />}
            </section>
          </div>

          <SummaryTable data={data} />

          <section className="min-w-0 rounded-xl bg-white p-4 md:p-5" style={CARD} data-testid="same-day-daily-table">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-gray-900">日別一覧</h3>
                <p className="mt-0.5 text-[11px] text-gray-500">全{formatNumber(data.daily.length)}日を表示。顧客コードは表示しません。</p>
              </div>
              <span className="text-[10px] text-gray-400">複数シナリオ人日は、該当人日のうち2シナリオ以上</span>
            </div>
            {data.daily.length ? (
              <div className="mt-3 max-h-[420px] overflow-auto rounded-lg border border-gray-100">
                <table className="w-full min-w-[650px] border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-gray-50">
                    <tr className="border-b border-gray-100 text-[10px] font-medium text-gray-500">
                      <th className="px-3 py-2">配信日</th>
                      <th className="px-2 py-2 text-right">受信顧客</th>
                      <th className="px-2 py-2 text-right">複数ステップ顧客</th>
                      <th className="px-2 py-2 text-right">該当人日</th>
                      <th className="px-2 py-2 text-right">該当メール</th>
                      <th className="px-2 py-2 text-right">複数シナリオ人日</th>
                      <th className="px-3 py-2 text-right">最多通数</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.daily.map(({ period, metrics }) => (
                      <tr key={period} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/70" data-testid={`same-day-day-${period}`}>
                        <th className="whitespace-nowrap px-3 py-2 font-medium text-gray-700">{prettyDate(period)}</th>
                        <td className="px-2 py-2 text-right tabular-nums text-gray-600">{formatNumber(metrics.recipientCustomers)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-gray-700">{formatNumber(metrics.affectedCustomers)}</td>
                        <td className="px-2 py-2 text-right tabular-nums font-semibold text-gray-800">{formatNumber(metrics.affectedCustomerDays)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-gray-700">{formatNumber(metrics.affectedDeliveries)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-gray-600">{formatNumber(metrics.crossScenarioCustomerDays)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-600">{formatNumber(metrics.maxPerCustomer)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyInline text="選択期間に日別データはありません。" />}
          </section>

          <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-[11px] leading-5 text-gray-600" data-testid="same-day-definitions">
            <div className="font-semibold text-gray-700">集計の読み方・注意点</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              <li>同日の「複数」は、異なるステップノードから2通以上を受信した顧客日です。該当メール数には最初の1通も含みます。</li>
              <li>複数ステップ顧客は期間内のユニーク人数、該当人日は顧客と日付の組数です。同じ人が複数日に該当すれば人日は複数になります。</li>
              <li>別シナリオの数は、該当人日のうち異なるシナリオが2つ以上の組数です。複数ステップ全体とは別の内訳です。</li>
              <li>完了したステップメールのみを対象とし、一斉配信は除外します。ノード・シナリオ判定は日付フィルター前の全ステップ履歴に基づきます。</li>
              <li>同日の解除との前後関係や因果関係はこの集計から分かりません。過去のCSVが欠けている場合、実際より少なく集計される可能性があります。</li>
            </ul>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-gray-400" data-testid="same-day-source-status">
            <span>
              データ取得日時：<Stamp value={data.fetchedAt} />
              {data.availableFrom && data.availableTo && <> ／ 履歴範囲：{prettyDate(data.availableFrom)} 〜 {prettyDate(data.availableTo)}</>}
              {!data.availableFrom && " ／ 利用可能な履歴期間はありません"}
            </span>
            <button type="button" onClick={() => queryClient.invalidateQueries({ queryKey: getGetSameDayStepDeliveriesQueryKey() })}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-gray-500 hover:bg-white hover:text-gray-800"
              data-testid="button-refresh-same-day"><RefreshCw size={11} /> 更新</button>
          </div>
        </div>
      )}
    </section>
  );
}

function EmptyInline({ text }: { text: string }) {
  return <div className="flex min-h-28 items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50/70 px-4 text-center text-xs text-gray-400">{text}</div>;
}
