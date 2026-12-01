import { useMemo, useState } from "react";
import { ArrowRight, Check, ChevronDown, CircleHelp, Info, Minus, Plus, RotateCcw, Route, Target, ZoomIn } from "lucide-react";
import { sampleData } from "./_data";
import "./_group.css";
import "./FigmaMap.css";

type RouteKey = "normal" | "amagift";
type Node = (typeof sampleData.nodes)[number];
const fmt = (n: number) => new Intl.NumberFormat("ja-JP").format(n);
const pct = (n: number | null | undefined) => n == null ? "—" : `${(n * 100).toFixed(1)}%`;
const routeNames: Record<RouteKey, string> = { normal: "通常経路", amagift: "アマギフQR経由" };
const branches = ["A", "B", "C", "D"];

function Metric({ label, value, note, quiet = false }: { label: string; value: string; note?: string; quiet?: boolean }) {
  return <div className={`lfm-metric${quiet ? " is-quiet" : ""}`}><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}

function StepNode({ node, index, selected, onSelect }: { node: Node; index: number; selected: boolean; onSelect: () => void }) {
  const branch = node.choice ? branches[node.column] : null;
  const unmeasured = !node.measured;
  return (
    <button className={`lfm-node${node.choice ? " is-branch" : " is-send"}${selected ? " is-selected" : ""}`} onClick={onSelect} aria-pressed={selected}>
      <div className="lfm-node-head">
        {branch && <span className={`lfm-branch-mark tone-${index % 4}`}>{branch}</span>}
        <div className="lfm-node-title">{node.label}</div>
        {!node.choice && <span className="lfm-send-tag">配信</span>}
      </div>
      {node.choice && <div className="lfm-choice">{node.choice}</div>}
      <div className="lfm-node-statline">
        <div className="lfm-estimate"><span>推定配信対象 <i>／ 理論値</i></span><strong>{fmt(node.reached)}<small>人</small></strong>{node.pending > 0 && <small>配信待ち {fmt(node.pending)}</small>}</div>
        <div className={`lfm-attribution${unmeasured ? " is-missing" : ""}`}><span>{unmeasured ? "計測状況" : "クリック・CV"}</span><b>{unmeasured ? "実績未取得" : "経路別に分離不可"}</b></div>
      </div>
      {unmeasured && <div className="lfm-measure-note"><Info size={12} />未計測のため「—」。0件ではありません</div>}
    </button>
  );
}

function MiniStep({ n }: { n: number }) {
  return <div className="lfm-prestep"><span>診断 {n}</span><strong>回答ステップ</strong><small>実績未取得</small></div>;
}

export function FigmaMap() {
  const [route, setRoute] = useState<RouteKey>("normal");
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(true);
  const routeData = sampleData.routeSummaries.find((item) => item.route === route);
  const nodes = useMemo(() => sampleData.nodes.filter((node) => node.route === route), [route]);
  const days = route === "normal" ? sampleData.normalDays : sampleData.amagiftDays;
  const byDay = useMemo(() => days.map((day) => ({ day, nodes: nodes.filter((node) => node.day === day) })), [days, nodes]);
  const currentNode = nodes.find((node) => node.id === selected);

  const changeRoute = (next: RouteKey) => { setRoute(next); setSelected(null); };
  const bumpZoom = (amount: number) => setZoom((value) => Math.min(1.18, Math.max(0.78, Number((value + amount).toFixed(2)))));

  return (
    <main className="lfm-shell">
      <header className="lfm-topbar">
        <div className="lfm-brand"><span className="lfm-brand-mark"><Route size={17} /></span><span>LINY <i>／</i> 分析</span></div>
        <div className="lfm-top-meta"><span className="lfm-live-dot" />シナリオ分析 <span className="lfm-breadcrumb">›</span> 診断シナリオ</div>
        <div className="lfm-top-right"><span className="lfm-sample-pill"><span />デザイン確認用サンプル</span><span className="lfm-updated">集計時点 2026.12.01 23:00</span></div>
      </header>
      <section className="lfm-intro">
        <div>
          <div className="lfm-eyebrow">JOURNEY ANALYSIS <span>·</span> TOOTHBRUSH DIAGNOSIS</div>
          <h1>診断シナリオ <em>フロー</em></h1>
          <p className="lfm-subtitle">お客さまの経路と、数字の確からしさをひと目で。</p>
        </div>
        <div className="lfm-intro-tools">
          <button className="lfm-tool-button" onClick={() => setShowNotes((v) => !v)} aria-expanded={showNotes}><CircleHelp size={15} />数字の読み方 <ChevronDown size={14} className={showNotes ? "rotated" : ""} /></button>
          <div className="lfm-zoom" aria-label="フローの表示倍率">
            <button onClick={() => bumpZoom(-0.1)} aria-label="縮小"><Minus size={14} /></button>
            <span>{Math.round(zoom * 100)}%</span>
            <button onClick={() => bumpZoom(0.1)} aria-label="拡大"><Plus size={14} /></button>
            <button className="lfm-reset" onClick={() => setZoom(1)} aria-label="倍率をリセット"><RotateCcw size={13} /></button>
          </div>
        </div>
      </section>

      {showNotes && <section className="lfm-trust-banner">
        <div className="lfm-trust-icon"><Target size={17} /></div>
        <div><strong>数字は「実測」と「推定」を分けて表示しています</strong><p>推定配信対象は経過日数・分岐条件から算出した理論値です。未計測のクリック・CVは「—」で示し、0件とは区別しています。</p></div>
        <button onClick={() => setShowNotes(false)} aria-label="説明を閉じる"><span>確認しました</span><Check size={14} /></button>
      </section>}

      <section className="lfm-toolbar">
        <div className="lfm-route-tabs" role="tablist" aria-label="経路を選択">
          {(["normal", "amagift"] as RouteKey[]).map((key) => <button key={key} role="tab" aria-selected={route === key} className={route === key ? "active" : ""} onClick={() => changeRoute(key)}>
            <span className={`lfm-route-icon ${key}`} />{routeNames[key]}{key === "normal" && <small>標準</small>}
          </button>)}
        </div>
        <div className="lfm-route-summary">
          <span className="lfm-summary-caption">{route === "normal" ? "シナリオ開始 → 診断回答" : "シナリオ開始 → 診断回答"}</span>
          <strong>{fmt(routeData?.started ?? 0)} <ArrowRight size={13} /> {fmt(routeData?.branched ?? 0)}<small>人</small></strong>
          <span className="lfm-answer-rate">回答率 <b>{pct(routeData?.branchRate)}</b></span>
        </div>
        <div className="lfm-toolbar-actions"><span className="lfm-key"><i />配信メッセージ</span><span className="lfm-key"><i className="unmeasured" />実績未取得</span><button className="lfm-focus-btn" onClick={() => { setZoom(1); document.querySelector(".lfm-flow-viewport")?.scrollTo({ top: 0, left: 0, behavior: "smooth" }); }}><ZoomIn size={14} />フローにフォーカス</button></div>
      </section>

      <div className="lfm-canvas-outer">
        <div className="lfm-canvas-controls"><span>JOURNEY MAP <b>/ {route === "normal" ? "01" : "02"}</b></span><span>拡大率 <b>{Math.round(zoom * 100)}%</b></span></div>
        <div className="lfm-flow-viewport">
          <div className="lfm-flow-stage" style={{ transform: `scale(${zoom})` }}>
            <aside className="lfm-menu-rail">
              <div className="lfm-rail-heading"><span className="lfm-rail-icon"><Target size={14} /></span><div><strong>リッチメニュー</strong><small>配信とは別の導線</small></div></div>
              <div className="lfm-rail-track">
                {sampleData.richMenu.map((menu, i) => <div className="lfm-menu-marker" key={menu.identifier}><span className="lfm-menu-dot">{i + 1}</span><div><b>Day {menu.day}</b><small>表示メニュー</small><code>{menu.identifier}</code></div></div>)}
              </div>
              <p className="lfm-rail-note">リンク実績はフロー内の配信数・クリック数に含めていません。</p>
            </aside>

            <section className="lfm-flow-main">
              <div className="lfm-flow-heading"><div><span className="lfm-section-kicker">CUSTOMER PATH</span><h2>{routeNames[route]}</h2></div><span className="lfm-period">配信切替 <b>2026.11.24</b></span></div>
              <div className="lfm-start-node"><span className="lfm-start-symbol"><Route size={16} /></span><div><small>ENTRY</small><strong>{route === "normal" ? "友だち追加" : "アマギフQR経由"}</strong></div><span className="lfm-start-count">開始 <b>{fmt(routeData?.started ?? 0)}</b> 人</span></div>
              <div className="lfm-main-stem" />

              {route === "normal" && <section className="lfm-preflight">
                <div className="lfm-preflight-heading"><span>STRUCTURE REFERENCE</span><b>診断前のステップ</b><small>現データでは計測対象外</small></div>
                <div className="lfm-presteps">{[1, 2, 3, 4, 5].map((n, i) => <div className="lfm-prestep-wrap" key={n}><MiniStep n={n} />{i < 4 && <ArrowRight className="lfm-pre-arrow" size={15} />}</div>)}</div>
                <div className="lfm-answer-gate"><span>回答あり</span><small>{fmt(routeData?.branched ?? 0)}人 ・ 回答率 {pct(routeData?.branchRate)}</small></div>
              </section>}
              {route === "amagift" && <div className="lfm-answer-gate lfm-gift-gate"><span>診断分岐なし</span><small>全員向け配信の経路</small></div>}

              <div className="lfm-days">
                {byDay.map(({ day, nodes: items }, dayIndex) => {
                  const branching = items.length > 1;
                  return <section className={`lfm-day${branching ? " has-branches" : ""}`} key={day}>
                    <div className="lfm-day-connector"><span /></div>
                    <div className="lfm-day-label"><span>DAY</span><b>{String(day).padStart(2, "0")}</b><i />{branching && <small>回答内容に応じて 4 分岐</small>}</div>
                    <div className={`lfm-node-row ${branching ? "branch-grid" : "single-node"}`}>
                      {items.map((node, index) => <StepNode key={node.id} node={node} index={index} selected={selected === node.id} onSelect={() => setSelected((value) => value === node.id ? null : node.id)} />)}
                    </div>
                    {branching && <div className="lfm-merge-caption"><span />4つの回答経路は次の全員向け配信へ合流</div>}
                  </section>;
                })}
                <div className="lfm-end-node"><span className="lfm-end-mark" />シナリオ終了 <b>Day 25</b></div>
              </div>
            </section>
            {route === "normal" && <aside className="lfm-unanswered">
              <div className="lfm-unanswered-link"><span /></div>
              <div className="lfm-unanswered-card"><div className="lfm-unanswered-icon"><CircleHelp size={17} /></div><div><span>STRUCTURE REFERENCE</span><strong>未回答ルート</strong><small>Day1 友だち追加後の配信</small></div><em>実績未取得</em></div>
              <div className="lfm-unanswered-link lower"><span /></div>
              <div className="lfm-unanswered-card is-muted"><div className="lfm-unanswered-icon"><CircleHelp size={17} /></div><div><strong>未回答・配信なし</strong><small>回答状況の実績は未取得</small></div><em>実績未取得</em></div>
              <p>未回答者数はデータがなく、回答数との差分からも推定していません。</p>
            </aside>}
          </div>
        </div>
        {currentNode && <aside className="lfm-detail-panel">
          <div className="lfm-detail-indicator"><span />選択中の工程</div>
          <div className="lfm-detail-content"><div><small>DAY {currentNode.day}</small><strong>{currentNode.label}</strong>{currentNode.choice && <span>回答：{currentNode.choice}</span>}</div>
            <div className="lfm-detail-metrics"><Metric label="推定配信対象 / 理論値" value={fmt(currentNode.reached)} note={currentNode.pending ? `配信待ち ${fmt(currentNode.pending)}` : "確定"} /><div className="lfm-detail-shared"><span>{currentNode.measured ? "クリック・CV" : "計測状況"}</span><b>{currentNode.measured ? "共通URL値 ／ 経路別に分離不可" : "実績未取得"}</b></div></div>
            <p className="lfm-detail-caveat">{currentNode.measured ? "共通URLのクリック・CVは経路やこの工程に帰属させず、フローの数値から除外しています。" : "計測URL未登録のため、クリックとCVは実績未取得です。0件を意味しません。"}</p>
          </div>
          <button className="lfm-detail-close" onClick={() => setSelected(null)}>閉じる</button>
        </aside>}
      </div>

      <footer className="lfm-footer">
        <div className="lfm-url-note"><Info size={15} /><div><b>共通URLの計測について</b><span>共通URLのクリック・CVは経路別に分離できません。通常経路・アマギフQR経由の各工程に同じ実績を割り当てていません。</span></div></div>
        <div className="lfm-data-note"><span className="lfm-sample-dot" />デザイン確認用サンプル <i>·</i> クリック・CVの値は表示サンプルです</div>
      </footer>
    </main>
  );
}

export default FigmaMap;
