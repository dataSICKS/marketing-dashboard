import type { LinyScenarioFlowResponse } from "@workspace/api-client-react";
import { formatNumber } from "@/lib/format";

/**
 * シナリオ（経路）ごとの合計を並べて比べる表。
 *
 * **配信数は延べ通数で、人数ではない。** 1人が複数の工程を受け取るため流入数より大きくなる。
 * 分岐のある工程は診断に回答した人しか入らないので、流入数×工程数にもならない。
 */

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };

const pct = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : `${(value * 100).toFixed(1)}%`;

type Row = LinyScenarioFlowResponse["routeSummaries"][number];

export default function LinyRouteSummary({ rows, labels, active, onSelect }: {
  rows: Row[];
  labels: Record<string, string>;
  active?: string;
  onSelect?: (route: string) => void;
}) {
  const order = ["v3", "newqr", "oldqr"];
  const sorted = [...rows].sort((a, b) => order.indexOf(a.route) - order.indexOf(b.route));
  if (sorted.length === 0) return null;

  const sum = (pick: (row: Row) => number) => sorted.reduce((total, row) => total + pick(row), 0);
  const total = {
    started: sum((row) => row.started),
    branched: sum((row) => row.branched),
    delivered: sum((row) => row.delivered),
    left: sum((row) => row.left),
    // 測れていない経路を足すと、アクセス0・CV0として薄まる。測れている経路だけで合計する
    clicks: sum((row) => (row.measured ? row.clicks : 0)),
    cv: sum((row) => (row.measured ? row.cv : 0)),
  };
  const measuredRoutes = sorted.filter((row) => row.measured);
  const unmeasured = sorted.filter((row) => !row.measured);

  return (
    <div className="rounded-lg bg-white px-4 py-3" style={CARD}>
      <h2 className="text-xs font-semibold text-gray-700">シナリオ別サマリー</h2>
      <p className="mt-0.5 mb-2 text-[11px] text-gray-500">
        配信数は<b>延べ通数</b>（1人が複数の工程を受け取ります）。CVRは「CV ÷ アクセス」、
        1通あたりは「CV ÷ 配信数」です。合計行の率は、各行の率の平均ではなく<b>合計から計算</b>しています。
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-gray-200 text-left text-[11px] text-gray-500">
              <th className="py-1.5 pr-3 font-medium">シナリオ</th>
              <th className="py-1.5 pr-3 text-right font-medium">流入数</th>
              <th className="py-1.5 pr-3 text-right font-medium">診断回答</th>
              <th className="py-1.5 pr-3 text-right font-medium">配信数（延べ）</th>
              <th className="py-1.5 pr-3 text-right font-medium">離脱（延べ）</th>
              <th className="py-1.5 pr-3 text-right font-medium">アクセス</th>
              <th className="py-1.5 pr-3 text-right font-medium">CV</th>
              <th className="py-1.5 pr-3 text-right font-medium">CVR</th>
              <th className="py-1.5 text-right font-medium">1通あたり</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => {
              const selected = row.route === active;
              return (
                <tr
                  key={row.route}
                  onClick={onSelect ? () => onSelect(row.route) : undefined}
                  className={`border-b border-gray-100 last:border-0 ${selected ? "bg-amber-50" : ""} ${onSelect ? "cursor-pointer hover:bg-gray-50" : ""}`}
                >
                  <td className={`py-1.5 pr-3 ${selected ? "font-semibold text-amber-700" : "text-gray-700"}`}>
                    {labels[row.route] ?? row.route}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-gray-800">{formatNumber(row.started)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-gray-500">
                    {formatNumber(row.branched)}
                    <span className="ml-1 text-[10px]">{pct(row.branchRate)}</span>
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-gray-800">{formatNumber(row.delivered)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-gray-500">{formatNumber(row.left)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-gray-800">
                    {row.measured ? formatNumber(row.clicks) : "—"}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-gray-800">
                    {row.measured ? formatNumber(row.cv) : "—"}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-gray-800">
                    {row.measured ? pct(row.cvr) : "—"}
                  </td>
                  <td className="py-1.5 text-right tabular-nums text-gray-500">
                    {row.measured ? pct(row.cvrOnDelivered) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-gray-300 font-semibold">
              <td className="py-1.5 pr-3 text-gray-700">合計</td>
              <td className="py-1.5 pr-3 text-right tabular-nums text-gray-800">{formatNumber(total.started)}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums text-gray-500">
                {formatNumber(total.branched)}
                <span className="ml-1 text-[10px] font-normal">
                  {pct(total.started ? total.branched / total.started : null)}
                </span>
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums text-gray-800">{formatNumber(total.delivered)}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums text-gray-500">{formatNumber(total.left)}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums text-gray-800">
                {measuredRoutes.length > 0 ? formatNumber(total.clicks) : "—"}
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums text-gray-800">
                {measuredRoutes.length > 0 ? formatNumber(total.cv) : "—"}
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums text-gray-800">
                {measuredRoutes.length > 0 ? pct(total.clicks ? total.cv / total.clicks : null) : "—"}
              </td>
              <td className="py-1.5 text-right tabular-nums text-gray-500">
                {measuredRoutes.length > 0 ? pct(total.delivered ? total.cv / total.delivered : null) : "—"}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {unmeasured.length > 0 && (
        <p className="mt-2 text-[11px] text-gray-500">
          「—」は未計測です。0件ではありません。配信URLが計測URLとして登録されていない経路では、
          アクセスがあってもログに残りません。
          <b className="text-amber-700">
            合計のアクセス・CVは、測れている{measuredRoutes.length}経路ぶんだけです
            （{unmeasured.map((row) => labels[row.route] ?? row.route).join("・")}は入っていません）。
          </b>
          流入数・配信数・離脱は全経路の合計です。
        </p>
      )}
    </div>
  );
}
