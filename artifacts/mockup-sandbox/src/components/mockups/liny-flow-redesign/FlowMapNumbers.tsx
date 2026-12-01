import { useMemo, useState } from "react";
import { ArrowDown, ArrowRight, Check, ChevronDown, CircleHelp, Info, Minus, Plus, RotateCcw, Route, Target, ZoomIn } from "lucide-react";
import { sampleData } from "./_data";
import "./flow-map-numbers.css";

type RouteKey = "normal" | "amagift";
type FlowNode = (typeof sampleData.nodes)[number];

const number = (value: number) => new Intl.NumberFormat("ja-JP").format(value);
const routeNames: Record<RouteKey, string> = { normal: "通常経路", amagift: "アマギフQR経由" };

function FlowCard({ node, index, selected, onSelect }: { node: FlowNode; index: number; selected: boolean; onSelect: () => void }) {
  const branch = node.choice ? ["A", "B", "C", "D"][node.column] : null;
  return (
    <button className={`fn-card ${node.choice ? "fn-card-branch" : "fn-card-send"} ${selected ? "fn-card-selected" : ""}`} onClick={onSelect} aria-pressed={selected}>
      <div className="fn-card-top">
        {branch && <span className={`fn-branch fn-branch-${index % 4}`}>{branch}</span>}
        <span className="fn-card-label">{node.label}</span>
        {!node.choice && <span className="fn-delivery">配信</span>}
      </div>
      {node.choice && <div className="fn-answer">{node.choice}</div>}
      <div className="fn-big-metric">
        <div><span>推定配信対象 <i>／ 理論値</i></span><strong>{number(node.reached)}<small>人</small></strong></div>
        <span className="fn-metric-flag">{node.pending > 0 ? `配信待ち ${number(node.pending)}` : "対象日経過"}</span>
      </div>
      <div className={`fn-card-foot ${!node.measured ? "fn-unmeasured" : ""}`}>
        <span>{node.measured ? "クリック・CV" : "計測状況"}</span>
        <b>{node.measured ? "経路別に分離不可" : "実績未取得"}</b>
      </div>
    </button>
  );
}

export function FlowMapNumbers() {
  const [route, setRoute] = useState<RouteKey>("normal");
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(true);
  const nodes = useMemo(() => sampleData.nodes.filter((node) => node.route === route), [route]);
  const days = route === "normal" ? sampleData.normalDays : sampleData.amagiftDays;
  const groups = useMemo(() => days.map((day) => ({ day, nodes: nodes.filter((node) => node.day === day) })), [days, nodes]);
  const summary = sampleData.routeSummaries.find((item) => item.route === route);
  const current = nodes.find((node) => node.id === selected);
  const zoomBy = (amount: number) => setZoom((currentZoom) => Math.max(.85, Math.min(1.15, Number((currentZoom + amount).toFixed(2)))));

  return (
    <main className="fn-shell">
      <header className="fn-topbar">
        <div className="fn-brand"><span className="fn-brand-icon"><Route size={17} /></span><b>LINY <i>／</i> 分析</b></div>
        <div className="fn-location"><span className="fn-live" />シナリオ分析 <b>›</b> 診断シナリオ</div>
        <div className="fn-top-right"><span className="fn-sample"><i />デザイン確認用サンプル</span><span>集計時点 2026.12.01 23:00</span></div>
      </header>

      <section className="fn-heading">
        <div><div className="fn-kicker">JOURNEY ANALYSIS <span>·</span> TOOTHBRUSH DIAGNOSIS</div><h1>診断シナリオ <em>フロー</em></h1><p>経路の流れはそのままに、数字の大きさで全体像をつかむ。</p></div>
        <div className="fn-heading-actions">
          <button className="fn-read-button" onClick={() => setShowNotes((value) => !value)} aria-expanded={showNotes}><CircleHelp size={15} />数字の読み方 <ChevronDown size={14} className={showNotes ? "fn-chevron-open" : ""} /></button>
          <div className="fn-zoom"><button onClick={() => zoomBy(-.1)} aria-label="縮小"><Minus size={14} /></button><span>{Math.round(zoom * 100)}%</span><button onClick={() => zoomBy(.1)} aria-label="拡大"><Plus size={14} /></button><button className="fn-reset" onClick={() => setZoom(1)} aria-label="倍率をリセット"><RotateCcw size={13} /></button></div>
        </div>
      </section>

      {showNotes && <section className="fn-note-banner"><span className="fn-note-icon"><Target size={17} /></span><div><b>「実測」と「推定」を、数字の見た目でも区別。</b><p>推定配信対象は経過日数・分岐条件から算出した理論値です。未計測のクリック・CVは「—」で示し、0件とは区別しています。</p></div><button onClick={() => setShowNotes(false)}>確認しました <Check size={14} /></button></section>}

      <section className="fn-toolbar">
        <div className="fn-tabs" role="tablist" aria-label="経路を選択">
          {(["normal", "amagift"] as RouteKey[]).map((key) => <button key={key} role="tab" aria-selected={route === key} className={route === key ? "fn-tab-active" : ""} onClick={() => { setRoute(key); setSelected(null); }}><span className={`fn-route-dot ${key}`} />{routeNames[key]}{key === "normal" && <small>標準</small>}</button>)}
        </div>
        <div className="fn-summary"><span>{route === "normal" ? "シナリオ開始 → 診断回答" : "シナリオ開始 → 診断回答"}</span><strong>{number(summary?.started ?? 0)} <ArrowRight size={14} /> {number(summary?.branched ?? 0)}<small>人</small></strong><em>回答率 <b>{((summary?.branchRate ?? 0) * 100).toFixed(1)}%</b></em></div>
        <div className="fn-toolbar-end"><span className="fn-legend"><i />配信メッセージ</span><span className="fn-legend"><i className="fn-legend-muted" />実績未取得</span><button onClick={() => { setZoom(1); document.querySelector(".fn-flow-window")?.scrollTo({ top: 0, left: 0, behavior: "smooth" }); }}><ZoomIn size={14} />フローにフォーカス</button></div>
      </section>

      <section className="fn-board">
        <div className="fn-board-meta"><span>JOURNEY MAP <b>/ {route === "normal" ? "01" : "02"}</b></span><span>拡大率 <b>{Math.round(zoom * 100)}%</b></span></div>
        <div className="fn-flow-window">
          <div className="fn-flow-layout" style={{ transform: `scale(${zoom})` }}>
            <aside className="fn-rail">
              <div className="fn-rail-head"><span><Target size={14} /></span><div><b>リッチメニュー</b><small>配信とは別の導線</small></div></div>
              <div className="fn-rail-items">{sampleData.richMenu.map((item, index) => <div className="fn-rail-item" key={item.identifier}><i>{index + 1}</i><div><b>Day {item.day}</b><small>表示メニュー</small><code>{item.identifier}</code></div></div>)}</div>
              <p>リンク実績はフロー内の配信数・クリック数に含めていません。</p>
            </aside>

            <section className="fn-main-flow">
              <div className="fn-flow-title"><div><span>CUSTOMER PATH</span><h2>{routeNames[route]}</h2></div><small>配信切替 <b>2026.11.24</b></small></div>
              <div className="fn-entry"><span className="fn-entry-icon"><Route size={16} /></span><div><small>ENTRY</small><b>{route === "normal" ? "友だち追加" : "アマギフQR経由"}</b></div><div className="fn-entry-count"><span>STARTED</span><b>{number(summary?.started ?? 0)}<small>人</small></b></div></div>
              <div className="fn-stem" />
              {route === "normal" ? <div className="fn-before">
                <div className="fn-before-heading"><span>STRUCTURE REFERENCE</span><b>診断前のステップ</b><small>現データでは計測対象外</small></div>
                <div className="fn-mini-flow">{[1, 2, 3, 4, 5].map((step, index) => <div className="fn-mini-wrap" key={step}><div className="fn-mini"><small>診断 {step}</small><b>回答ステップ</b><i>実績未取得</i></div>{index < 4 && <ArrowRight size={14} />}</div>)}</div>
                <div className="fn-answer-gate"><span>回答あり</span><b>{number(summary?.branched ?? 0)} 人</b><small>回答率 {((summary?.branchRate ?? 0) * 100).toFixed(1)}%</small></div>
              </div> : <div className="fn-answer-gate fn-gift-gate"><span>診断分岐なし</span><small>全員向け配信の経路</small></div>}

              <div className="fn-days">
                {groups.map(({ day, nodes: dayNodes }) => {
                  const branched = dayNodes.length > 1;
                  return <section className={`fn-day ${branched ? "fn-day-branching" : ""}`} key={day}>
                    <div className="fn-day-connector"><i /></div>
                    <div className="fn-day-heading"><span>DAY</span><b>{String(day).padStart(2, "0")}</b>{branched && <small>回答内容に応じて 4 分岐</small>}</div>
                    <div className={`fn-card-grid ${branched ? "fn-grid-branch" : ""}`}>{dayNodes.map((node, index) => <FlowCard key={node.id} node={node} index={index} selected={selected === node.id} onSelect={() => setSelected((value) => value === node.id ? null : node.id)} />)}</div>
                    {branched && <div className="fn-merge"><span />4つの回答経路は次の全員向け配信へ合流</div>}
                  </section>;
                })}
                <div className="fn-end"><i />シナリオ終了 <b>Day 25</b></div>
              </div>
            </section>
            {route === "normal" && <aside className="fn-unanswered"><div className="fn-unanswered-line" /><div className="fn-unanswered-card"><CircleHelp size={17} /><div><small>STRUCTURE REFERENCE</small><b>未回答ルート</b><span>Day1 友だち追加後の配信</span></div><i>実績未取得</i></div><div className="fn-unanswered-line fn-line-short" /><div className="fn-unanswered-card fn-unanswered-muted"><CircleHelp size={17} /><div><b>未回答・配信なし</b><span>回答状況の実績は未取得</span></div><i>実績未取得</i></div><p>未回答者数はデータがなく、回答数との差分からも推定していません。</p></aside>}
          </div>
        </div>
        {current && <div className="fn-detail"><div className="fn-detail-heading"><span>選択中の工程</span><b>DAY {current.day}　{current.label}</b>{current.choice && <small>回答：{current.choice}</small>}</div><div className="fn-detail-metric"><small>推定配信対象 / 理論値</small><strong>{number(current.reached)}<i>人</i></strong></div><div className="fn-detail-metric"><small>{current.measured ? "クリック・CV" : "計測状況"}</small><b>{current.measured ? "共通URL値 ／ 経路別に分離不可" : "実績未取得"}</b></div><button onClick={() => setSelected(null)}>閉じる</button></div>}
      </section>

      <footer className="fn-footer"><div><Info size={15} /><p><b>共通URLの計測について</b><span>共通URLのクリック・CVは経路別に分離できません。各工程に同じ実績を割り当てていません。</span></p></div><small><i />デザイン確認用サンプル <b>·</b> クリック・CVの値は表示サンプルです</small></footer>
    </main>
  );
}

export default FlowMapNumbers;
