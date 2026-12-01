import type { LinyScenarioFlowNode } from "@workspace/api-client-react";
import { formatNumber } from "@/lib/format";

/**
 * 診断シナリオのフロー図。Figmaのフロー図（board flpzQZCqmw4KHHouwQp9J2）と同じ並びで、
 * 工程ごとに 配信数 / クリック数 / CV数 / CVR を出す。
 *
 * **配信数だけ理論値。** 見た人が実配信数と取り違えないよう、数字の横に印を出す。
 * **未計測の工程は「0」ではなく「未計測」と出す。** 計測URLとして登録していないURLは
 * クリックされてもログに残らないため、0と区別できないと誤った結論になる。
 */

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };

const pct = (value: number | null | undefined, digits = 1) =>
  value === null || value === undefined ? "—" : `${(value * 100).toFixed(digits)}%`;

/** CVRの濃淡。母数が小さいうちに色で煽らないよう、クリックが10未満なら色をつけない。 */
function cvrTone(node: LinyScenarioFlowNode): string {
  const cvr = node.cvr;
  if (!node.measured || node.clicks < 10 || cvr === null || cvr === undefined) return "text-gray-400";
  if (cvr >= 0.1) return "text-emerald-600 font-semibold";
  if (cvr >= 0.03) return "text-amber-600 font-semibold";
  return "text-gray-600";
}

function Metric({ label, value, note, tone }: {
  label: string; value: string; note?: string; tone?: string;
}) {
  return (
    <div className="flex-1 min-w-0">
      <div className="text-[10px] text-gray-400 leading-tight">{label}</div>
      <div className={`text-sm tabular-nums leading-tight ${tone ?? "text-gray-800"}`}>{value}</div>
      {note && <div className="text-[9px] text-gray-400 leading-tight">{note}</div>}
    </div>
  );
}

export function FlowCard({ node }: { node: LinyScenarioFlowNode }) {
  const unmeasured = !node.measured;
  return (
    <div className="rounded-lg bg-white px-3 py-2.5" style={CARD}>
      <div className="flex items-start justify-between gap-2">
        <div className="text-xs font-medium text-gray-800 leading-snug">{node.label}</div>
        {node.choice && (
          <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[9px] text-gray-500">分岐</span>
        )}
      </div>
      <div className="mt-2 flex gap-2">
        <Metric
          label="配信数"
          value={formatNumber(node.reached)}
          note={node.pending > 0 ? `残り${formatNumber(node.pending)}` : "確定"}
          tone="text-gray-800"
        />
        <Metric
          label="クリック"
          value={unmeasured ? "—" : formatNumber(node.clicks)}
          note={unmeasured ? undefined : `${formatNumber(node.clickFriends)}人`}
        />
        <Metric label="CV" value={unmeasured ? "—" : formatNumber(node.cv)} />
        <Metric
          label="CVR"
          value={unmeasured ? "—" : pct(node.cvr)}
          note={unmeasured ? undefined : `対配信 ${pct(node.cvrOnReach)}`}
          tone={cvrTone(node)}
        />
        <Metric
          label="離脱"
          value={formatNumber(node.blocked)}
          note={node.blockRate ? pct(node.blockRate) : undefined}
          tone={node.blockRate && node.blockRate >= 0.05 ? "text-rose-600 font-semibold" : "text-gray-600"}
        />
      </div>
      {unmeasured && (
        <div className="mt-1.5 rounded bg-amber-50 px-1.5 py-1 text-[10px] text-amber-700">
          未計測（0件ではありません）
        </div>
      )}
    </div>
  );
}

/** 工程の間の縦線。分岐では合流・分岐を1本の縦線で簡略に表す。 */
function Connector({ branching }: { branching: boolean }) {
  return (
    <div className="flex h-5 items-stretch justify-center" aria-hidden>
      <div className={`w-px ${branching ? "bg-gray-300" : "bg-gray-200"}`} />
    </div>
  );
}

function DayRow({ day, nodes }: { day: number; nodes: LinyScenarioFlowNode[] }) {
  const branching = nodes.length > 1;
  return (
    <div>
      <div className="mb-1 flex items-center gap-2">
        <span className="rounded bg-gray-800 px-1.5 py-0.5 text-[10px] font-medium text-white tabular-nums">
          Day {day}
        </span>
        {branching && <span className="text-[10px] text-gray-400">診断の回答で4分岐</span>}
      </div>
      <div className={branching ? "grid grid-cols-2 gap-2 lg:grid-cols-4" : ""}>
        {nodes.map((node) => <FlowCard key={node.id} node={node} />)}
      </div>
    </div>
  );
}

export default function LinyFlowDiagram({ nodes, days, title, subtitle, summary }: {
  nodes: LinyScenarioFlowNode[];
  days: number[];
  title: string;
  subtitle: string;
  summary?: { started: number; branched: number; branchRate?: number | null };
}) {
  const byDay = days.map((day) => ({ day, items: nodes.filter((n) => n.day === day) }));
  const gap = summary ? summary.started - summary.branched : 0;
  return (
    <section className="min-w-0 flex-1">
      <header className="mb-3">
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
        <p className="text-xs text-gray-500">{subtitle}</p>
        {summary && (
          <p className="mt-1 text-xs text-gray-500">
            シナリオ開始 <span className="tabular-nums font-medium text-gray-900">{formatNumber(summary.started)}</span> 人
            <span className="mx-1 text-gray-300">→</span>
            診断に回答 <span className="tabular-nums font-medium text-gray-900">{formatNumber(summary.branched)}</span> 人
            {summary.branchRate !== null && summary.branchRate !== undefined && (
              <span className="ml-1 text-gray-400">（{(summary.branchRate * 100).toFixed(1)}%）</span>
            )}
            {gap > 0 && (
              <span className="ml-2 text-[11px] text-amber-600">
                未回答の{formatNumber(gap)}人は分岐のある工程の分母に入りません
              </span>
            )}
          </p>
        )}
      </header>
      {byDay.map(({ day, items }, index) => (
        <div key={day}>
          {index > 0 && <Connector branching={items.length > 1} />}
          <DayRow day={day} nodes={items} />
        </div>
      ))}
      <Connector branching={false} />
      <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-3 py-2 text-center text-xs text-gray-500">
        シナリオ終了（Day25）
      </div>
    </section>
  );
}
