import { useMemo, useState } from "react";
import {
  useGetLinyCvCohorts,
  getGetLinyCvCohortsQueryKey,
  type GetLinyCvCohortsGrain,
} from "@workspace/api-client-react";
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { Info, Users, Target, Percent, Clock } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatNumber } from "@/lib/format";

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };
const YELLOW = "#FBBF24";
const YELLOW_DARK = "#D97706";
const SWITCH_DATE = "2026-11-24";
const DATE_INPUT_CLS = "rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-800 focus:border-amber-500 focus:outline-none";

const GRAINS: { value: GetLinyCvCohortsGrain; label: string; colLabel: string }[] = [
  { value: "day", label: "日別", colLabel: "友だち追加日" },
  { value: "week", label: "週別", colLabel: "追加週（月曜起点）" },
  { value: "month", label: "月別", colLabel: "友だち追加月" },
];

const pct = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined ? "—" : `${(v * 100).toFixed(digits)}%`;

function formatCohortLabel(cohort: string, grain: GetLinyCvCohortsGrain): string {
  if (grain === "month") return cohort.replace("-", "/");
  if (grain === "week") return `${cohort.replace(/-/g, "/")}〜`;
  return cohort.replace(/-/g, "/");
}

function shortCohortTick(cohort: string, grain: GetLinyCvCohortsGrain): string {
  if (grain === "month") return cohort.replace("-", "/");
  return cohort.slice(5).replace("-", "/");
}

function recent30DaysStart(): string {
  const now = new Date();
  now.setDate(now.getDate() - 29);
  return now.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
}

function heatBg(cvr: number | null, maxCvr: number): string | undefined {
  if (cvr === null || cvr <= 0 || maxCvr <= 0) return undefined;
  const ratio = Math.min(1, cvr / maxCvr);
  return `rgba(251, 191, 36, ${(0.12 + ratio * 0.34).toFixed(2)})`;
}

export default function LinyCohortsPage() {
  const [grain, setGrain] = useState<GetLinyCvCohortsGrain>("day");
  const [dateFrom, setDateFrom] = useState<string>(SWITCH_DATE);
  const [dateTo, setDateTo] = useState<string>("");

  const rangeError = dateFrom && dateTo && dateFrom > dateTo ? "期間の開始日が終了日より後です。" : null;
  const recentStart = useMemo(() => recent30DaysStart(), []);
  const isSinceSwitch = dateFrom === SWITCH_DATE && !dateTo;
  const isRecent30 = dateFrom === recentStart && !dateTo;
  const isAllPeriod = !dateFrom && !dateTo;

  const queryParams = useMemo(() => ({
    grain,
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
  }), [grain, dateFrom, dateTo]);

  const query = useGetLinyCvCohorts(queryParams, {
    query: {
      queryKey: getGetLinyCvCohortsQueryKey(queryParams),
      enabled: !rangeError,
      staleTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
      placeholderData: (prev) => prev,
    },
  });

  const data = query.data;
  const rows = data?.rows ?? [];
  const summary = data?.summary;
  const grainMeta = GRAINS.find((g) => g.value === grain) ?? GRAINS[0];

  const maxWindowCvr = useMemo(() => {
    let max = 0;
    for (const row of rows) {
      for (const w of row.windows) {
        if (w.cvr !== null && w.cvr > max) max = w.cvr;
      }
    }
    return max;
  }, [rows]);

  const chartRows = useMemo(
    () =>
      rows.map((r) => ({
        label: shortCohortTick(r.cohort, grain),
        fullLabel: formatCohortLabel(r.cohort, grain),
        friends: r.friends,
        totalCv: r.totalCv,
        totalCvrPct: r.totalCvr !== null ? Number((r.totalCvr * 100).toFixed(2)) : null,
      })),
    [rows, grain],
  );

  // Show newest cohorts first in the matrix table so recent dates are immediately visible.
  const tableRows = useMemo(() => [...rows].reverse(), [rows]);

  return (
    <div className="space-y-5 p-6">
      <header>
        <h1 className="text-xl font-semibold text-gray-900">LINE コホート分析</h1>
        <p className="mt-1 text-sm text-gray-500">
          友だち追加日・人数ごとのCV数と経過日数別CVR（購入完了タグ基準）。
          {data?.asOf && (
            <span className="ml-2 text-xs text-gray-400">
              集計時点 {new Date(data.asOf).toLocaleString("ja-JP")}
            </span>
          )}
        </p>
      </header>

      <div className="rounded-lg bg-white px-4 py-3" style={CARD} data-testid="liny-cohorts-filters">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-100 p-0.5" role="group" aria-label="コホート粒度">
              {GRAINS.map((g) => (
                <button
                  key={g.value}
                  type="button"
                  aria-pressed={grain === g.value}
                  onClick={() => setGrain(g.value)}
                  data-testid={`button-cohort-grain-${g.value}`}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${grain === g.value ? "bg-amber-100 text-amber-800 shadow-sm" : "text-gray-600 hover:bg-white"}`}
                >
                  {g.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-100 p-0.5" role="group" aria-label="期間プリセット">
              <button
                type="button"
                aria-pressed={isSinceSwitch}
                onClick={() => { setDateFrom(SWITCH_DATE); setDateTo(""); }}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${isSinceSwitch ? "bg-amber-100 text-amber-800 shadow-sm" : "text-gray-600 hover:bg-white"}`}
              >
                切り替え日（{SWITCH_DATE}）以降
              </button>
              <button
                type="button"
                aria-pressed={isRecent30}
                onClick={() => { setDateFrom(recentStart); setDateTo(""); }}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${isRecent30 ? "bg-amber-100 text-amber-800 shadow-sm" : "text-gray-600 hover:bg-white"}`}
              >
                直近30日
              </button>
              <button
                type="button"
                aria-pressed={isAllPeriod}
                onClick={() => { setDateFrom(""); setDateTo(""); }}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${isAllPeriod ? "bg-amber-100 text-amber-800 shadow-sm" : "text-gray-600 hover:bg-white"}`}
              >
                全期間
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className={DATE_INPUT_CLS}
                aria-label="追加日の開始日"
              />
              <span className="text-xs text-gray-400">〜</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className={DATE_INPUT_CLS}
                aria-label="追加日の終了日"
              />
            </div>
          </div>

          {query.isFetching && <span className="text-xs text-amber-700" role="status">集計中...</span>}
        </div>
        {rangeError && <p className="mt-2 text-xs text-red-600" role="alert">{rangeError}</p>}
      </div>

      {rangeError && !data ? (
        <div className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800" style={CARD}>
          期間の開始日と終了日を修正してください。
        </div>
      ) : query.isLoading && !data ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
          </div>
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      ) : query.isError || !data ? (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" style={CARD}>
          コホートデータを取得できませんでした。
          {query.error instanceof Error ? ` ${query.error.message}` : ""}
        </div>
      ) : (
        <>
          {data.cvTag.totalEvents === 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs leading-5 text-amber-950" data-testid="liny-cohorts-tag-pending">
              <Info size={14} className="mt-0.5 shrink-0 text-amber-700" />
              <span>
                現在「{data.cvTag.name}」タグの付与履歴が0件のためCVは0表示です。LINY側で「{data.cvTag.name}」タグの付与が始まると、追加日ごとのCV・経過日数別CVRが自動で集計されます。
              </span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              icon={<Users size={16} />}
              label="対象友だち数"
              value={`${formatNumber(summary?.totalFriends ?? 0)}人`}
              sub={`${rows.length}コホート`}
            />
            <KpiCard
              icon={<Target size={16} />}
              label="累計CV"
              value={`${formatNumber(summary?.totalCv ?? 0)}件`}
              sub={`基準タグ：${data.cvTag.name}`}
            />
            <KpiCard
              icon={<Percent size={16} />}
              label="累計CVR"
              value={pct(summary?.totalCvr)}
              sub="累計CV ÷ 対象友だち数"
            />
            <KpiCard
              icon={<Clock size={16} />}
              label="7日 / 30日CVR"
              value={`${pct(summary?.day7Cvr)} / ${pct(summary?.day30Cvr)}`}
              sub="満了済みの友だちのみ分母"
            />
          </div>

          <section className="rounded-xl bg-white p-4 md:p-5" style={CARD} data-testid="card-liny-cohorts-chart">
            <h2 className="text-sm font-bold text-gray-900">追加人数と累計CVRの推移</h2>
            <p className="mt-0.5 text-[11px] text-gray-500">棒：友だち追加人数 ／ 折れ線：累計CVR（%）</p>
            {chartRows.length === 0 ? (
              <p className="py-12 text-center text-xs text-gray-400">選択した期間の友だちデータはありません。</p>
            ) : (
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartRows} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#6B7280" }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11, fill: "#6B7280" }} allowDecimals={false} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: "#6B7280" }} unit="%" />
                    <Tooltip
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.fullLabel ?? ""}
                      formatter={(val, name) => {
                        if (name === "累計CVR") return [`${val ?? 0}%`, name];
                        return [`${formatNumber(Number(val ?? 0))}人`, name];
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar yAxisId="left" dataKey="friends" name="追加人数" fill={YELLOW} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
                    <Line yAxisId="right" type="monotone" dataKey="totalCvrPct" name="累計CVR" stroke={YELLOW_DARK} strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="overflow-hidden rounded-xl bg-white" style={CARD} data-testid="card-liny-cohorts-table">
            <div className="border-b border-gray-100 px-4 py-3 md:px-5">
              <h2 className="text-sm font-bold text-gray-900">友だち追加コホート表（経過日数別CVR）</h2>
              <p className="mt-0.5 text-[11px] text-gray-500">
                各窓のCVRは経過日数を満了した友だちだけを分母にしています。* は一部未満了、— は全員未満了です。
              </p>
            </div>
            {tableRows.length === 0 ? (
              <p className="py-12 text-center text-xs text-gray-400">表示できるコホートはありません。</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-xs" data-testid="table-liny-cohorts">
                  <thead className="bg-gray-50 text-gray-500">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-medium">{grainMeta.colLabel}</th>
                      <th className="px-3 py-2.5 text-right font-medium">追加人数</th>
                      <th className="px-3 py-2.5 text-right font-medium">累計CV</th>
                      <th className="px-3 py-2.5 text-right font-medium">累計CVR</th>
                      <th className="px-3 py-2.5 text-right font-medium">1日以内</th>
                      <th className="px-3 py-2.5 text-right font-medium">7日以内</th>
                      <th className="px-3 py-2.5 text-right font-medium">14日以内</th>
                      <th className="px-3 py-2.5 text-right font-medium">30日以内</th>
                    </tr>
                  </thead>
                  <tbody className="text-gray-700">
                    {tableRows.map((row) => (
                      <tr key={row.cohort} className="border-t border-gray-100 hover:bg-gray-50/70">
                        <th scope="row" className="px-4 py-2.5 text-left font-medium tabular-nums text-gray-900">
                          {formatCohortLabel(row.cohort, grain)}
                        </th>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-gray-900">
                          {formatNumber(row.friends)}人
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(row.totalCv)}件</td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-amber-800">
                          {pct(row.totalCvr)}
                        </td>
                        {row.windows.map((w) => (
                          <td
                            key={w.days}
                            className="px-3 py-2.5 text-right tabular-nums"
                            style={{ background: heatBg(w.cvr, maxWindowCvr) }}
                            title={`満了 ${formatNumber(w.matured)}人 / CV ${formatNumber(w.converted)}件`}
                          >
                            {w.matured === 0 ? (
                              <span className="text-gray-300">—</span>
                            ) : (
                              <div>
                                <div className={`font-medium ${w.complete ? "text-gray-900" : "text-gray-500"}`}>
                                  {pct(w.cvr)}{!w.complete && "*"}
                                </div>
                                <div className="text-[10px] text-gray-400">
                                  {formatNumber(w.converted)}/{formatNumber(w.matured)}
                                </div>
                              </div>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function KpiCard({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl bg-white p-4" style={CARD}>
      <div className="flex items-center justify-between text-xs font-medium text-gray-500">
        <span>{label}</span>
        <span className="rounded-md bg-amber-50 p-1.5 text-amber-700">{icon}</span>
      </div>
      <div className="mt-2 text-2xl font-bold tracking-tight text-gray-900 tabular-nums">{value}</div>
      <div className="mt-1 text-[11px] text-gray-400">{sub}</div>
    </div>
  );
}
