import { useMemo, useState } from "react";
import { ArrowDown, ArrowRight, GitBranch, Info, Route } from "lucide-react";
import { sampleData } from "../liny-flow-redesign/_data";
import "./branch-flow.css";

type RouteKey = "normal" | "amagift";

const routeNames: Record<RouteKey, string> = {
  normal: "通常経路",
  amagift: "アマギフQR経由",
};
const fmt = (value: number) => new Intl.NumberFormat("ja-JP").format(value);
const branchColors = ["gold", "rose", "sage", "stone"];

export function BranchFlow() {
  const [route, setRoute] = useState<RouteKey>("normal");
  const [selected, setSelected] = useState<string | null>(null);
  const nodes = useMemo(() => sampleData.nodes.filter((node) => node.route === route), [route]);
  const summary = sampleData.routeSummaries.find((item) => item.route === route);
  const entryNodes = nodes.filter((node) => node.day === 0);
  const branches = entryNodes.filter((node) => node.choice);
  const branchFollowups = nodes.filter((node) => node.day === 2 && node.choice);
  const mergeNode = nodes.find((node) => node.day === 4 && !node.choice);
  const giftNodes = nodes.filter((node) => node.day > 0);
  const active = nodes.find((node) => node.id === selected);

  return (
    <main className="bf-shell">
      <header className="bf-topbar">
        <div className="bf-brand"><span><Route size={16} /></span><b>LINY <i>/</i> 分析</b></div>
        <div className="bf-crumb"><span />シナリオ分析 <b>›</b> 診断シナリオ</div>
        <div className="bf-sample"><i />デザイン確認用サンプル</div>
      </header>

      <section className="bf-heading">
        <div>
          <div className="bf-eyebrow">JOURNEY ANALYSIS <span>·</span> ROUTE STRUCTURE</div>
          <h1>分岐の先まで、<em>迷わず追える。</em></h1>
          <p>回答ごとの4経路と、全員向け配信への合流点をひと目で確認。</p>
        </div>
        <div className="bf-route-switch" role="tablist" aria-label="経路を選択">
          {(["normal", "amagift"] as RouteKey[]).map((key) => (
            <button key={key} role="tab" aria-selected={route === key} className={route === key ? "is-active" : ""} onClick={() => { setRoute(key); setSelected(null); }}>
              <span className={`bf-route-dot ${key}`} />{routeNames[key]}{key === "normal" && <small>標準</small>}
            </button>
          ))}
        </div>
      </section>

      <section className="bf-overview">
        <div className="bf-overview-lead"><span className="bf-overview-icon"><GitBranch size={17} /></span><div><small>ROUTE OVERVIEW</small><b>{routeNames[route]}</b></div></div>
        <div className="bf-overview-flow"><span>シナリオ開始</span><ArrowRight size={15} /><strong>{fmt(summary?.started ?? 0)}<small>人</small></strong><span className="bf-overview-separator">→</span><span>診断回答</span><strong>{fmt(summary?.branched ?? 0)}<small>人</small></strong></div>
        <div className="bf-rate"><small>回答率</small><b>{((summary?.branchRate ?? 0) * 100).toFixed(1)}<i>%</i></b></div>
      </section>

      <section className="bf-board">
        <div className="bf-board-head">
          <div><span>SCENARIO MAP <b>/ {route === "normal" ? "01" : "02"}</b></span><h2>{route === "normal" ? "回答内容で分かれる4つの道" : "アマギフQRから始まる一本道"}</h2></div>
          <div className="bf-legend"><span><i className="bf-legend-branch" />回答別の配信</span><span><i className="bf-legend-common" />全員向け配信</span></div>
        </div>

        {route === "normal" ? (
          <>
            <div className="bf-entry-node">
              <div className="bf-entry-mark"><Route size={17} /></div>
              <div className="bf-entry-copy"><small>ENTRY · DAY 00</small><b>友だち追加</b></div>
              <div className="bf-entry-total"><small>STARTED</small><b>{fmt(summary?.started ?? 0)}<i>人</i></b></div>
              <div className="bf-entry-down"><ArrowDown size={16} /></div>
            </div>
            <div className="bf-gate-label"><span>診断回答で分岐</span><b>回答あり {fmt(summary?.branched ?? 0)} 人</b><small>各レーンは回答ごとに独立</small></div>

            <div className="bf-lanes">
              {branches.map((node, index) => {
                const next = branchFollowups.find((item) => item.column === node.column);
                return (
                  <article className={`bf-lane bf-lane-${branchColors[index]}`} key={node.id}>
                    <div className="bf-lane-head">
                      <span className="bf-lane-letter">{String.fromCharCode(65 + index)}</span>
                      <div><small>ANSWER PATH {String.fromCharCode(65 + index)}</small><b>{node.label.replace(/^[A-D]：/, "")}</b></div>
                    </div>
                    <button className={`bf-node bf-node-branch ${selected === node.id ? "selected" : ""}`} onClick={() => setSelected(selected === node.id ? null : node.id)} aria-pressed={selected === node.id}>
                      <span className="bf-node-overline">DAY 00 · 診断回答後</span>
                      <b>{node.label.replace(/^[A-D]：/, "")}</b>
                      <span className="bf-node-choice">回答「{node.choice}」</span>
                      <span className="bf-node-metric"><strong>{fmt(node.reached)}</strong><i>人</i><small>推定配信対象</small></span>
                      <span className="bf-node-foot">{node.pending > 0 ? `配信待ち ${fmt(node.pending)}` : "対象日経過"} <i>·</i> 理論値</span>
                    </button>
                    <div className="bf-lane-link"><span /><small>同じ回答者へ</small><ArrowDown size={15} /></div>
                    {next ? (
                      <button className={`bf-node bf-node-branch bf-node-next ${selected === next.id ? "selected" : ""}`} onClick={() => setSelected(selected === next.id ? null : next.id)} aria-pressed={selected === next.id}>
                        <span className="bf-node-overline">DAY 02 · 回答別フォロー</span>
                        <b>{next.label.replace(/^悩みに答える（|）$/g, "")}</b>
                        <span className="bf-node-choice">経路 {String.fromCharCode(65 + index)} のみ</span>
                        <span className="bf-node-metric"><strong>{fmt(next.reached)}</strong><i>人</i><small>推定配信対象</small></span>
                        <span className="bf-node-foot">配信待ち {fmt(next.pending)} <i>·</i> 理論値</span>
                      </button>
                    ) : <div className="bf-node-missing">この日に回答別配信はありません</div>}
                    <div className="bf-lane-tail" aria-hidden="true" />
                  </article>
                );
              })}
            </div>

            <div className="bf-merge-track" aria-hidden="true"><span /><span /><span /><span /></div>
            <div className="bf-merge-callout"><span className="bf-merge-icon"><GitBranch size={17} /></span><div><small>MERGE POINT · DAY 04</small><b>4つの経路がここで合流</b><p>以降の配信は回答内容に関わらず、対象者全員へ届きます。</p></div><div className="bf-merge-count"><small>全員向け</small><b>{fmt(mergeNode?.reached ?? 572)}<i>人</i></b></div></div>
            <div className="bf-after-merge">
              <div className="bf-after-stem"><ArrowDown size={15} /></div>
              <button className={`bf-node bf-node-common ${selected === mergeNode?.id ? "selected" : ""}`} onClick={() => mergeNode && setSelected(selected === mergeNode.id ? null : mergeNode.id)} aria-pressed={selected === mergeNode?.id}>
                <span className="bf-common-tag">全員向け配信</span><span className="bf-node-overline">DAY 04</span><b>{mergeNode?.label ?? "選ばれる理由"}</b><span className="bf-node-metric"><strong>{fmt(mergeNode?.reached ?? 572)}</strong><i>人</i><small>推定配信対象</small></span><span className="bf-node-foot">配信待ち {fmt(mergeNode?.pending ?? 12)} <i>·</i> 理論値</span>
              </button>
              <div className="bf-after-note">合流後は同じ配信シナリオへ続く</div>
            </div>
          </>
        ) : (
          <>
            <div className="bf-entry-node bf-entry-gift">
              <div className="bf-entry-mark"><Route size={17} /></div><div className="bf-entry-copy"><small>ENTRY · DAY 00</small><b>アマギフQR経由</b></div><div className="bf-entry-total"><small>STARTED</small><b>{fmt(summary?.started ?? 0)}<i>人</i></b></div>
            </div>
            <div className="bf-linear-stem"><ArrowDown size={16} /><span>分岐なし · 全員が同じ経路へ</span></div>
            <div className="bf-gift-timeline">
              {giftNodes.map((node, index) => <button key={node.id} className={`bf-gift-step ${selected === node.id ? "selected" : ""}`} onClick={() => setSelected(selected === node.id ? null : node.id)} aria-pressed={selected === node.id}>
                <span className="bf-gift-day">DAY <b>{String(node.day).padStart(2, "0")}</b></span><div><small>{index === 0 ? "WELCOME" : "ALL RECIPIENTS"}</small><b>{node.label}</b></div><strong>{fmt(node.reached)}<i>人</i></strong><span className="bf-gift-status">推定配信対象</span>
              </button>)}
            </div>
          </>
        )}
        {active && <div className="bf-selection"><span><Info size={15} /></span><div><small>選択中の工程</small><b>DAY {String(active.day).padStart(2, "0")}　{active.label}</b><p>推定配信対象 {fmt(active.reached)} 人 · {active.measured ? "クリック・CVは経路別に分離できません" : "クリック・CVの実績未取得"}</p></div><button onClick={() => setSelected(null)}>閉じる</button></div>}
      </section>

      <footer className="bf-footer"><Info size={15} /><p><b>数字の見方</b><span>配信対象は経過日数から算出した理論値です。クリック・CVは共通URLのため経路別に割り当てていません。</span></p><small><i /> サンプル値 · 2026.12.01 集計</small></footer>
    </main>
  );
}

export default BranchFlow;
