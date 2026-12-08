import type { LinyScenarioFlowNode } from "@workspace/api-client-react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatNumber } from "@/lib/format";
import { buildStepPerformanceRows, type StepPerformanceRow as Row } from "@/lib/liny-step-performance";

type Node = LinyScenarioFlowNode;

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };
const pct = (value: number | null) => value == null ? "—" : `${(value * 100).toFixed(1)}%`;
const count = (value: number | null) => value == null ? "—" : formatNumber(value);


function CountTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload?: Row; dataKey?: string; value?: number | null; color?: string }> }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="max-w-xs rounded-md border border-gray-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-gray-900">{row.chartLabel} · {row.label}</p>
      {row.choice && <p className="mt-0.5 text-gray-600">回答「{row.choice}」</p>}
      {row.shared && <p className="mt-1 font-medium text-amber-800">共通計測URL：クリック・CVは2経路合算</p>}
      <div className="mt-2 space-y-1">
        {payload?.map((item) => (
          <p key={item.dataKey} className="flex justify-between gap-5 text-gray-700">
            <span>{item.dataKey === "chartClicks" ? "クリック数" : "CV数"}</span>
            <strong className="tabular-nums">{count(item.value ?? null)}</strong>
          </p>
        ))}
      </div>
    </div>
  );
}

function RateTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload?: Row; value?: number | null }> }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="max-w-xs rounded-md border border-gray-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-gray-900">{row.chartLabel} · {row.label}</p>
      {row.choice && <p className="mt-0.5 text-gray-600">回答「{row.choice}」</p>}
      <p className="mt-1 text-gray-700">CVR（CV ÷ クリック数）: <strong>{pct(row.cvrValue)}</strong></p>
      {row.shared && <p className="mt-1 font-medium text-amber-800">共通計測URL：クリック・CVは2経路合算</p>}
    </div>
  );
}

function ChartKey({ rows }: { rows: Row[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-gray-100 pt-2">
      {rows.map((row) => (
        <span key={row.id} className="max-w-full break-words text-[10px] leading-relaxed text-gray-500">
          <b className="mr-1 font-mono text-gray-700">{row.chartLabel}</b>
          {row.choice ? `回答「${row.choice}」` : row.label}
          {row.shared && <em className="ml-1 not-italic font-medium text-amber-800">· 2経路合算</em>}
        </span>
      ))}
    </div>
  );
}

export default function LinyStepPerformance({ nodes, sharedIdentifiers = [] }: {
  nodes: Node[];
  sharedIdentifiers?: string[];
}) {
  const rows = buildStepPerformanceRows(nodes, sharedIdentifiers);
  const chartWidth = Math.max(560, rows.length * 66);
  const measuredRows = rows.filter((row) => row.measured);
  const hasMeasured = measuredRows.length > 0;
  const measuredResultsAreZero = hasMeasured && measuredRows.every((row) => row.clicks === 0 && row.cv === 0);
  const hasCalculableCvr = rows.some((row) => row.cvrValue != null);

  return (
    <section className="overflow-hidden rounded-lg bg-white" style={CARD} aria-labelledby="liny-step-performance-title">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-gray-100 px-4 py-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-700">MEASURED RESULTS</p>
          <h2 id="liny-step-performance-title" className="mt-0.5 text-sm font-semibold text-gray-900">工程・回答別の実績比較</h2>
          <p className="mt-1 max-w-3xl text-[11px] leading-relaxed text-gray-500">
            工程ごとの独立した計測値です。推定配信対象は実配信数ではなく、クリック人数は工程間で合算できません。
          </p>
        </div>
        {!hasMeasured && rows.length > 0 && (
          <span className="rounded bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-800">未計測：— は0件ではありません</span>
        )}
      </header>
      {measuredResultsAreZero && (
        <p className="border-b border-amber-100 bg-amber-50/70 px-4 py-2 text-[11px] leading-relaxed text-amber-900" role="status">
          現在取得できた計測結果はクリック・CVともに0件です。計測URLの登録・実績の取り込み状況も確認してください。
        </p>
      )}

      {rows.length === 0 ? (
        <div className="px-4 py-6 text-xs text-gray-500">この経路の工程データはありません。</div>
      ) : (
        <>
          <div className="overflow-x-auto" tabIndex={0} aria-label="工程別実績テーブル。狭い画面では横にスクロールできます">
            <table className="w-full min-w-[850px] border-collapse text-left text-xs">
              <caption className="sr-only">選択経路の工程・回答別計測実績</caption>
              <thead className="bg-[#FAF9F6] text-[10px] font-medium text-gray-500">
                <tr>
                  <th scope="col" className="px-3 py-2.5 font-medium">工程・回答</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">推定配信対象</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">クリック人数</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">クリック数</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">CV数</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">CVR <span className="font-normal">(CV ÷ クリック数)</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((row) => (
                  <tr key={row.id} data-testid={`row-liny-performance-${row.id}`} className="align-top hover:bg-[#FCFBF8]">
                    <th scope="row" className="max-w-[360px] px-3 py-2.5 font-medium text-gray-800">
                      <span className="block">{row.chartLabel} · {row.label}</span>
                      {row.choice && <span className="mt-0.5 block break-words font-normal text-gray-500">回答「{row.choice}」</span>}
                      {!row.measured && <span className="mt-0.5 block text-[10px] font-normal text-amber-700">未計測（0件ではありません）</span>}
                      {row.shared && <span className="mt-0.5 block text-[10px] font-medium text-amber-800">共通計測URL：クリック・CVは通常／アマギフの2経路合算</span>}
                    </th>
                    <td className="px-3 py-2.5 text-right tabular-nums text-gray-600">{formatNumber(row.reached)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-gray-700">{row.measured && row.clickFriends > 0 ? `${formatNumber(row.clickFriends)}人` : "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-medium text-gray-800">{row.measured ? formatNumber(row.clicks) : "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-medium text-gray-800">{row.measured ? formatNumber(row.cv) : "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-amber-800">{row.measured ? pct(row.cvrValue) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid gap-3 border-t border-gray-100 p-3 xl:grid-cols-2">
            <article className="min-w-0 rounded-md border border-gray-100 bg-[#FCFBF8] p-3">
              <h3 className="text-xs font-semibold text-gray-800">クリック数・CV数</h3>
              <p className="mt-0.5 text-[10px] text-gray-500">工程ごとの件数比較 · 縦軸は0起点</p>
              <div className="mt-2 overflow-x-auto" tabIndex={0} aria-label="クリック数とCV数の棒グラフ。横にスクロールできます">
                <div className="h-[230px]" style={{ width: chartWidth, minWidth: "100%" }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={rows} margin={{ top: 6, right: 12, bottom: 4, left: 2 }} barGap={3}>
                      <CartesianGrid stroke="#ECE9E2" vertical={false} />
                      <XAxis dataKey="chartLabel" tick={{ fontSize: 10, fill: "#77736B" }} interval={0} axisLine={{ stroke: "#D8D4CB" }} tickLine={false} />
                      <YAxis allowDecimals={false} domain={[0, "auto"]} tick={{ fontSize: 10, fill: "#77736B" }} axisLine={false} tickLine={false} width={42} />
                      <Tooltip content={<CountTooltip />} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="chartClicks" name="クリック数" fill="#61A9BD" radius={[3, 3, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                      <Bar dataKey="chartCv" name="CV数" fill="#CED14E" radius={[3, 3, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <ChartKey rows={rows} />
            </article>

            <article className="min-w-0 rounded-md border border-gray-100 bg-[#FCFBF8] p-3">
              <h3 className="text-xs font-semibold text-gray-800">工程別CVR</h3>
              <p className="mt-0.5 text-[10px] text-gray-500">CV ÷ クリック数 · 未計測とクリック0件は線をつなぎません</p>
              <div className="mt-2 overflow-x-auto" tabIndex={0} aria-label="工程別CVRの折れ線グラフ。横にスクロールできます">
                <div className="h-[230px]" style={{ width: chartWidth, minWidth: "100%" }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={rows} margin={{ top: 6, right: 12, bottom: 4, left: 2 }}>
                      <CartesianGrid stroke="#ECE9E2" vertical={false} />
                      <XAxis dataKey="chartLabel" tick={{ fontSize: 10, fill: "#77736B" }} interval={0} axisLine={{ stroke: "#D8D4CB" }} tickLine={false} />
                      <YAxis tickFormatter={(value: number) => `${(value * 100).toFixed(0)}%`} domain={[0, 1]} tick={{ fontSize: 10, fill: "#77736B" }} axisLine={false} tickLine={false} width={42} />
                      <Tooltip content={<RateTooltip />} />
                      <Line type="linear" dataKey="cvrValue" name="CVR" stroke="#61A9BD" strokeWidth={2} dot={{ r: 3, fill: "#61A9BD", strokeWidth: 0 }} activeDot={{ r: 5 }} connectNulls={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
              {!hasCalculableCvr && hasMeasured && (
                <p className="mt-1 text-[10px] leading-relaxed text-amber-800" role="status">クリックが0件のためCVRは算出できません</p>
              )}
              <ChartKey rows={rows} />
            </article>
          </div>
        </>
      )}
    </section>
  );
}
