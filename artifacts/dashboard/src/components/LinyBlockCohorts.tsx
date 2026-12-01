import type { LinyScenarioFlowResponse } from "@workspace/api-client-react";
import { formatNumber } from "@/lib/format";

/**
 * 友だち追加コホート別のブロック率。
 *
 * **窓ごとに分母が違う。** 追加から7日しか経っていない人を30日窓に入れると、
 * ブロックする時間が無い人で薄まって「最近は良い」という嘘が出る。
 * 満了していない窓は率を出さず、満了人数を添えて「まだ増える」と分かるようにする。
 */

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };
const LABEL: Record<number, string> = { 1: "当日（即ブロック）", 7: "7日以内", 30: "30日以内" };

const pct = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : `${(value * 100).toFixed(1)}%`;

export default function LinyBlockCohorts({ rows }: { rows: LinyScenarioFlowResponse["blockCohorts"] }) {
  if (rows.length === 0) return null;
  const windows = rows[0].windows.map((w) => w.days);
  // 新しい週から見たいので降順。多すぎると読めないので直近12週
  const recent = [...rows].reverse().slice(0, 12);

  return (
    <div className="rounded-lg bg-white px-4 py-3" style={CARD}>
      <h2 className="text-xs font-semibold text-gray-700">友だち追加コホート別のブロック率（週別）</h2>
      <p className="mt-0.5 mb-2 text-[11px] text-gray-500">
        分母は窓ごとに「その日数ぶん経過した人」に限っています。満了していない窓は率を出しません（
        <span className="text-amber-600">◦</span> 印）。
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-gray-200 text-left text-[11px] text-gray-500">
              <th className="py-1.5 pr-3 font-medium">追加週</th>
              <th className="py-1.5 pr-3 text-right font-medium">新規</th>
              {windows.map((days) => (
                <th key={days} className="py-1.5 pr-3 text-right font-medium">{LABEL[days] ?? `${days}日以内`}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {recent.map((row) => (
              <tr key={row.cohort} className="border-b border-gray-100 last:border-0">
                <td className="py-1.5 pr-3 tabular-nums text-gray-700">{row.cohort.slice(5).replace("-", "/")}〜</td>
                <td className="py-1.5 pr-3 text-right tabular-nums text-gray-700">{formatNumber(row.friends)}</td>
                {row.windows.map((w) => (
                  <td key={w.days} className="py-1.5 pr-3 text-right tabular-nums">
                    <span className={w.rate != null && w.rate >= 0.2 ? "font-semibold text-rose-600" : "text-gray-700"}>
                      {pct(w.rate)}
                    </span>
                    <span className="ml-1 text-[10px] text-gray-400">
                      {formatNumber(w.blocked)}/{formatNumber(w.matured)}
                    </span>
                    {!w.complete && <span className="ml-0.5 text-amber-500">◦</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
