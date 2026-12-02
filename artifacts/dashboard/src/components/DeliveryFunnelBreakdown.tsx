import type { LtvDeliveryFunnel } from "@workspace/api-client-react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatNumber } from "@/lib/format";

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };
const pct = (value: number) => `${(value * 100).toFixed(2)}%`;

export function DeliveryFunnelBreakdown({ funnel }: { funnel: LtvDeliveryFunnel }) {
  if (!Array.isArray(funnel.purchaseAgeBreakdown) || !Array.isArray(funnel.purchaseCohorts)) {
    return <p role="status" className="text-xs text-gray-500">内訳の新しい集計データを取得してください。</p>;
  }
  const ageRows = funnel.purchaseAgeBreakdown;
  const cohortRows = funnel.purchaseCohorts;
  const totalOptouts = funnel.optedOut;
  const sumAge = ageRows.reduce((sum, row) => sum + row.count, 0);
  const sumRecipients = cohortRows.reduce((sum, row) => sum + row.recipients, 0);
  const sumCohortOptouts = cohortRows.reduce((sum, row) => sum + row.optedOut, 0);
  const hasData = funnel.available && totalOptouts !== null && funnel.recipients !== null;
  return (
    <div className="space-y-3.5" data-testid="delivery-funnel-breakdown">
      <section className="min-w-0 overflow-hidden rounded-xl bg-white" style={CARD} data-testid="card-purchase-age-breakdown">
        <div className="border-b border-gray-100 px-4 py-3 md:px-5">
          <h2 className="text-sm font-bold text-gray-900">配信後に解除した顧客：購入状況の内訳</h2>
          <p className="mt-1 text-[11px] leading-5 text-gray-500">
            上の解除顧客KPIと同じ母集団です。購入月だけでなく、購入照合なし・購入月不明・購入前解除も含めて全件を分解します。
          </p>
        </div>
        {!hasData ? (
          <div className="px-4 py-8 text-center text-xs leading-5 text-gray-500">
            配信履歴が利用できないため、この条件の解除内訳は判定できません。購入記録が見つからないことを、解除なしとは扱いません。
          </div>
        ) : totalOptouts === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-gray-500">この条件では確認できた配信後解除はありません（0人）。</div>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-x-2 border-b border-gray-100 bg-amber-50/60 px-4 py-2.5 text-xs" data-testid="purchase-age-reconciled-total">
              <span className="font-semibold text-gray-800">内訳合計 {formatNumber(sumAge)} 人</span>
              <span className="text-gray-500">＝ 配信後解除KPI {formatNumber(totalOptouts)} 人</span>
              {sumAge !== totalOptouts && <span role="alert" className="text-red-700">件数が一致していません。集計結果を確認してください。</span>}
            </div>
            {ageRows.length ? (
              <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.9fr)] md:p-5">
                <div className="min-w-0" style={{ height: Math.max(250, ageRows.length * 27) }} data-testid="chart-purchase-age-breakdown">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={ageRows} layout="vertical" margin={{ top: 4, right: 30, left: 8, bottom: 4 }}>
                      <CartesianGrid stroke="#F1F2F0" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fill: "#74766F", fontSize: 10 }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="label" width={120} tick={{ fill: "#494B46", fontSize: 10 }} tickLine={false} axisLine={false} />
                      <Tooltip formatter={(value, _name, item) => {
                        const point = item as { payload?: { share: number } };
                        return [`${formatNumber(Number(value))} 人（${pct(point.payload?.share ?? 0)}）`, "解除顧客"];
                      }} />
                      <Bar dataKey="count" name="解除顧客" fill="#61A9BD" radius={[0, 3, 3, 0]} maxBarSize={22}>
                        {ageRows.map((row) => <Cell key={row.key} fill={row.key.startsWith("month_") ? "#61A9BD" : "#979797"} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[340px] border-collapse text-xs" data-testid="purchase-age-breakdown-table">
                    <thead className="text-[10px] text-gray-500"><tr className="border-b border-gray-100">
                      <th className="py-2 text-left font-medium">購入状況</th><th className="px-2 py-2 text-right font-medium">解除顧客</th><th className="py-2 text-right font-medium">構成比</th>
                    </tr></thead>
                    <tbody>{ageRows.map((row) => <tr key={row.key} className="border-b border-gray-50 last:border-0">
                      <th className="py-2.5 text-left font-medium text-gray-700">{row.label}</th>
                      <td className="px-2 py-2.5 text-right tabular-nums text-gray-800">{formatNumber(row.count)} 人</td>
                      <td className="py-2.5 text-right tabular-nums text-gray-500">{pct(row.share)}</td>
                    </tr>)}</tbody>
                    <tfoot><tr className="border-t border-gray-200 font-semibold text-gray-800">
                      <th className="py-2.5 text-left">合計</th><td className="px-2 py-2.5 text-right tabular-nums">{formatNumber(sumAge)} 人</td><td className="py-2.5 text-right tabular-nums">{pct(totalOptouts ? sumAge / totalOptouts : 0)}</td>
                    </tr></tfoot>
                  </table>
                </div>
              </div>
            ) : <div className="px-4 py-8 text-center text-xs text-gray-500">解除顧客はいますが、購入状況の内訳データはまだありません。</div>}
          </>
        )}
      </section>

      <section className="min-w-0 overflow-hidden rounded-xl bg-white" style={CARD} data-testid="card-delivery-cohorts">
        <div className="border-b border-gray-100 px-4 py-3 md:px-5">
          <h2 className="text-sm font-bold text-gray-900">初回購入月別の配信対象コホート</h2>
          <p className="mt-1 text-[11px] leading-5 text-gray-500">購入月ごとに、配信対象者を分母として解除率を比較します。未知の購入月も同じ配信母集団に残します。</p>
        </div>
        {!hasData ? <div className="px-4 py-8 text-center text-xs text-gray-500">配信対象と解除のコホートを判定できません。</div> : (
          <>
            <div className="flex flex-wrap gap-x-4 gap-y-1 border-b border-gray-100 bg-[#F7FAFA] px-4 py-2.5 text-[11px] tabular-nums text-gray-600" data-testid="delivery-cohort-totals">
              <span>配信対象合計 <strong className="text-gray-900">{formatNumber(sumRecipients)} 人</strong> ／ KPI {formatNumber(funnel.recipients!)} 人</span>
              <span>解除合計 <strong className="text-gray-900">{formatNumber(sumCohortOptouts)} 人</strong> ／ KPI {formatNumber(totalOptouts!)} 人</span>
              {(sumRecipients !== funnel.recipients || sumCohortOptouts !== totalOptouts) && <span role="alert" className="text-red-700">合計がKPIと一致していません。</span>}
            </div>
            {cohortRows.length ? <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-xs" data-testid="delivery-cohort-table">
                <thead className="bg-[#F7F8F6] text-[10px] text-gray-500"><tr className="text-left">
                  <th className="px-4 py-2 font-medium">初回購入月</th><th className="px-3 py-2 text-right font-medium">配信対象</th><th className="px-3 py-2 text-right font-medium">うち解除</th><th className="px-4 py-2 text-right font-medium">解除率</th>
                </tr></thead>
                <tbody>{cohortRows.map((row) => <tr key={row.month} className="border-t border-gray-100">
                  <th className="px-4 py-2.5 text-left font-medium text-gray-700">{row.month === "unknown" ? "購入月不明・照合なし" : row.month.replace("-", "/")}</th>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(row.recipients)} 人</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(row.optedOut)} 人</td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-gray-800">{row.rate == null ? "未算出" : pct(row.rate)}</td>
                </tr>)}</tbody>
                <tfoot className="border-t border-gray-200 bg-[#F7F8F6] font-semibold text-gray-800"><tr>
                  <th className="px-4 py-2.5 text-left">合計</th><td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(sumRecipients)} 人</td><td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(sumCohortOptouts)} 人</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{funnel.rate == null ? "未算出" : pct(funnel.rate)}</td>
                </tr></tfoot>
              </table>
            </div> : <div className="px-4 py-8 text-center text-xs text-gray-500">表示できる購入月コホートはありません。解除KPIは上部に独立して表示しています。</div>}
          </>
        )}
      </section>
    </div>
  );
}
