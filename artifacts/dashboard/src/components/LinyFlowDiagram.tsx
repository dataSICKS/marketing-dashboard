import { useState } from "react";
import type { LinyScenarioFlowNode } from "@workspace/api-client-react";
import { ArrowDown, GitBranch, Info, Route } from "lucide-react";
import { formatNumber } from "@/lib/format";
import "./liny-flow-diagram.css";

type Node = LinyScenarioFlowNode;
type Summary = { started: number; branched: number; branchRate?: number | null };
const pct = (n: number | null | undefined) => n == null ? "—" : `${(n * 100).toFixed(1)}%`;

function NodeCard({ node, selected, onSelect, shared }: {
  node: Node; selected: boolean; onSelect: () => void; shared: boolean;
}) {
  return (
    <button type="button" className={`lf-node ${selected ? "selected" : ""}`} onClick={onSelect} aria-pressed={selected}>
      <span className="lf-overline">DAY {String(node.day).padStart(2, "0")} · {node.choice ? "回答別配信" : node.unanswered ? "未回答者向け配信" : "全員向け配信"}</span>
      <strong className="lf-node-title">{node.label}</strong>
      {node.choice && <span className="lf-choice">回答「{node.choice}」</span>}
      <span className="lf-count"><strong>{formatNumber(node.reached)}</strong><span>人</span><small>推定配信対象</small></span>
      <span className="lf-status">理論値{node.left > 0 ? ` · 離脱済み ${formatNumber(node.left)}人` : ""} · {node.pending > 0 ? `未到来 ${formatNumber(node.pending)}人` : "対象日経過"}</span>
      <span className="lf-node-bottom">
        <span className="lf-result"><span>アクセス</span><b>{node.measured ? formatNumber(node.clicks) : "—"}</b></span>
        <span className="lf-result"><span>CV</span><b>{node.measured ? formatNumber(node.cv) : "—"}</b></span>
        <span className="lf-result"><span>CVR</span><b>{node.measured ? pct(node.cvr) : "—"}</b></span>
      </span>
      <span className="lf-node-blocked"><span>離脱</span><b>{formatNumber(node.blocked)}<small> 人 · {pct(node.blockRate)}</small></b></span>
      {!node.measured && <span className="lf-unmeasured">未計測（0件ではありません）</span>}
      {shared && node.measured && <span className="lf-shared">アクセス・CVは経路合算</span>}
    </button>
  );
}

/** Consecutive steps using the same answer are lanes; new questions form new lanes. */
function flowBlocks(nodes: Node[], days: number[]) {
  const blocks: { branch: Node["branch"]; days: number[]; nodes: Node[] }[] = [];
  for (const day of days) {
    const items = nodes.filter(n => n.day === day);
    if (!items.length) continue;
    const branch = items[0].branch;
    const previous = blocks.at(-1);
    if (branch !== "all" && previous?.branch === branch) {
      previous.days.push(day);
      previous.nodes.push(...items);
    } else {
      blocks.push({ branch, days: [day], nodes: items });
    }
  }
  return blocks;
}

export default function LinyFlowDiagram({ nodes, days, title, subtitle, summary, sharedIdentifiers = [] }: {
  nodes: Node[]; days: number[]; title: string; subtitle: string; summary?: Summary;
  sharedIdentifiers?: string[];
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const active = nodes.find(n => n.id === selected);
  const blocks = flowBlocks(nodes, days);
  const hasBranches = nodes.some(n => n.branch !== "all");
  const shared = new Set(sharedIdentifiers);
  const isShared = (node: Node) => node.identifiers.some(id => shared.has(id));
  const renderNode = (node: Node) => <NodeCard key={node.id} node={node} selected={node.id === selected} onSelect={() => setSelected(selected === node.id ? null : node.id)} shared={isShared(node)} />;
  return (
    <section className="lf-diagram">
      <div className="lf-overview">
        <div className="lf-route-title"><span className="lf-icon"><GitBranch size={19} /></span><div><span className="lf-overline">ROUTE OVERVIEW</span><h2>{title}</h2></div></div>
        {summary && <div className="lf-summary">
          <span>シナリオ開始 <b>{formatNumber(summary.started)}</b> 人</span>
          {hasBranches && <><span aria-hidden>→</span><span>診断回答 <b>{formatNumber(summary.branched)}</b> 人</span><span className="lf-rate">回答率 <b>{pct(summary.branchRate)}</b></span></>}
        </div>}
      </div>
      <div className="lf-board">
        <header className="lf-board-header"><div><span className="lf-overline">SCENARIO MAP</span><h3>{hasBranches ? "回答ごとの分岐と、全員向け配信への合流" : "アマギフQRから始まる配信フロー"}</h3><p>{subtitle}</p></div><span className="lf-legend">黄色の線：シナリオの接続</span></header>
        <p className="lf-caption"><Info size={14} />人数は実配信数ではなく理論値です。線は工程のつながりを表し、人数の移動や離脱を示すものではありません。</p>
        {nodes.length === 0 ? <p className="p-6 text-sm text-gray-500">この経路の工程データはありません。</p> : (
          <div className="lf-scroll" tabIndex={0} aria-label="配信フロー。狭い画面では横にスクロールできます">
            <div className={`lf-map ${hasBranches ? "" : "lf-map-linear"}`}>
              <div className="lf-entry"><span className="lf-icon"><Route size={18} /></span><div><small>ENTRY</small><strong>シナリオ開始</strong></div><b>{summary ? formatNumber(summary.started) : "—"}<small> 人</small></b></div>
              {blocks.map((block, index) => {
                const branching = block.branch !== "all";
                const previousBranching = index > 0 && blocks[index - 1].branch !== "all";
                if (!branching) {
                  const unanswered = Boolean(block.nodes[0]?.unanswered);
                  const stem = <div className="lf-stem" aria-hidden><ArrowDown size={15} /></div>;
                  const lead = (title: string, kind: string) => (
                    <div className="lf-merge-label"><GitBranch size={16} /><b>{title}</b><span>DAY {String(block.days[0]).padStart(2, "0")} · {kind}</span></div>
                  );
                  return (
                  <div key={`${block.branch}-${block.days[0]}`}>
                    {unanswered
                      ? <>{stem}{lead("診断に答えなかった人だけ", "未回答者向け配信")}</>
                      : previousBranching
                      ? <><div className="lf-merge-lines" aria-hidden />{lead("回答別の4経路が合流", "全員向け配信")}</>
                      : stem}
                    <div className="lf-common">{block.nodes.map(renderNode)}</div>
                  </div>
                  );
                }
                const columns = [...new Set(block.nodes.map(n => n.column))].sort((a, b) => a - b);
                return (
                  <div key={`${block.branch}-${block.days[0]}`} className="lf-branch-block">
                    <div className="lf-stem" aria-hidden><ArrowDown size={15} /></div>
                    <div className="lf-gate"><GitBranch size={16} /><b>{block.branch.toUpperCase()}の回答で4分岐</b><span>同じ回答の工程を縦に表示</span></div>
                    <div className="lf-split-lines" aria-hidden />
                    <div className="lf-lanes" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
                      {columns.map((column, laneIndex) => {
                        const laneNodes = block.nodes.filter(n => n.column === column);
                        return <article className="lf-lane" key={column}>
                          <header className="lf-lane-header"><span>{String.fromCharCode(65 + laneIndex)}</span><div><small>{block.branch.toUpperCase()} · 回答 {laneIndex + 1}</small><strong>{laneNodes[0]?.choice}</strong></div></header>
                          {laneNodes.map((node, i) => <div key={node.id}>{i > 0 && <div className="lf-lane-link"><span>同じ回答者へ</span><ArrowDown size={14} /></div>}{renderNode(node)}</div>)}
                          <div className="lf-lane-tail" aria-hidden />
                        </article>;
                      })}
                    </div>
                  </div>
                );
              })}
              <div className="lf-stem" aria-hidden><ArrowDown size={15} /></div>
              <div className="lf-end">シナリオ終了</div>
            </div>
          </div>
        )}
        {active && <aside className="lf-detail" aria-label="選択した工程の実績">
          <div className="lf-detail-head"><div><span className="lf-overline">DAY {active.day} · 選択中の工程</span><h4>{active.label}</h4></div><button type="button" onClick={() => setSelected(null)}>閉じる</button></div>
          <dl className="lf-detail-metrics">
            {[["推定配信対象（理論値）", `${formatNumber(active.reached)}人`], ["この日までに離脱", `${formatNumber(active.left)}人`], ["アクセス数", active.measured ? formatNumber(active.clicks) : "—"], ["アクセス人数", active.measured && active.clickFriends > 0 ? `${formatNumber(active.clickFriends)}人` : "—"], ["CV数", active.measured ? formatNumber(active.cv) : "—"], ["CVR（CV ÷ アクセス）", active.measured ? pct(active.cvr) : "—"], ["対推定配信対象のCV率", active.measured ? pct(active.cvrOnReach) : "—"]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          {!active.measured && <p>未計測のため「—」と表示しています。0件ではありません。</p>}
          {active.left > 0 && <p>「この日までに離脱」は、この工程の日が来る前にシナリオ停止かブロックで抜けた人数です。推定配信対象には含めていません。</p>}
          {isShared(active) && <p>この工程は複数経路でURLが共通です。アクセス・CVは経路合算で、経路別には分離できません。対推定配信対象のCV率も経路単独の実績として比較しないでください。</p>}
          {active.identifiers.length > 0 && <p className="break-all">計測URL識別子：{active.identifiers.join(" / ")}</p>}
        </aside>}
      </div>
    </section>
  );
}
