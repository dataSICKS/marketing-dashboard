import type { LtvOptoutAnalysis } from "@workspace/api-client-react";
import { formatNumber } from "@/lib/format";

/**
 * 初回購入月コホート。**分母はその月に初めて買った顧客の全員**（解除した人だけではない）。
 *
 * 下部の「初回配信月ごとのコホート」とは束ね方が違う。あちらはメルマガが初めて届いた月で、
 * 配信設計の評価に使う。こちらは購入の月で、LTV分析と同じ軸で並ぶ。
 *
 * 定義は列見出しに書く。表の外に注記を積まない。
 */

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };
const pct = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : `${(value * 100).toFixed(2)}%`;

export function LtvPurchaseCohorts({ rows }: { rows: LtvOptoutAnalysis["purchaseMonthCohorts"] }) {
  const shown = [...rows].reverse();
  const understated = shown.filter((row) => row.beforeOptoutData).length;
  return (
    <section className="bg-white rounded-xl overflow-hidden" style={CARD} data-testid="card-purchase-cohorts">
      <div className="px-4 md:px-6 py-3" style={{ borderBottom: "1px solid #F3F4F6" }}>
        <h2 className="text-sm font-bold text-gray-900">
          初回購入月コホート
          <span className="ml-2 text-xs font-normal text-gray-400">{formatNumber(shown.length)} ヶ月</span>
        </h2>
      </div>
      {shown.length === 0 ? (
        <div className="py-10 text-center text-xs text-gray-400">条件に一致するコホートがありません。</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr className="text-left">
                <th className="px-4 py-2 font-medium">初回購入月</th>
                <th className="px-3 py-2 font-medium text-right">購入顧客</th>
                <th className="px-3 py-2 font-medium text-right">うち解除</th>
                <th className="px-3 py-2 font-medium text-right">解除率</th>
                <th className="px-3 py-2 font-medium text-right">解除までの中央値</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.month} className="border-t border-gray-100" data-testid={`row-cohort-${row.month}`}>
                  <td className="px-4 py-2 tabular-nums text-gray-800 whitespace-nowrap">
                    {row.month.replace("-", "/")}
                    {row.beforeOptoutData && (
                      <span className="ml-1.5 rounded bg-gray-100 px-1 py-0.5 text-[10px] text-gray-500"
                        title="この月が終わる前の解除は記録に無いため、実際より低く出ます">過少</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.purchasers)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.optouts)}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${row.beforeOptoutData ? "text-gray-400" : "text-gray-800"}`}>
                    {pct(row.rate)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-500">
                    {row.medianMonthIndex === null || row.medianMonthIndex === undefined
                      ? "—" : `${row.medianMonthIndex}ヶ月目`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {understated > 0 && (
        <p className="px-4 md:px-6 py-2 text-[11px] text-gray-400" style={{ borderTop: "1px solid #F3F4F6" }}>
          「過少」{formatNumber(understated)}ヶ月は解除データの開始より前の月です。
        </p>
      )}
    </section>
  );
}
