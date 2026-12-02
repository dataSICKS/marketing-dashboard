import { useState } from "react";
import type {
  OptoutMailAnalysis, OptoutMailNodeItem,
  OptoutBlastResponse, MaScenarioSummary,
} from "@workspace/api-client-react";
import { AlertTriangle, Info } from "lucide-react";
import { OptoutMonthCohorts } from "./OptoutMonthCohorts";
import { formatNumber } from "@/lib/format";

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };
const BAR = "#61A9BD";
const BAR_THIN = "#C7DCE4";
/** 母数が小さいところは率が暴れるので、色を落として「根拠が弱い」と分かるようにする。 */
const THIN_EVIDENCE = 500;

/** 率は小数2桁。1.79% と 1.8% では、テンプレート間の差の読み方が変わる。 */
const pct = (value: number) => `${(value * 100).toFixed(2)}%`;

function Section({ title, lead, children, testId }: {
  title: string; lead: string; children: React.ReactNode; testId: string;
}) {
  return (
    <section className="bg-white rounded-xl p-4 md:p-6 min-w-0" style={CARD} data-testid={testId}>
      <h2 className="text-sm font-bold text-gray-900">{title}</h2>
      <p className="mt-0.5 text-xs leading-5 text-gray-400">{lead}</p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return <th className={`px-3 py-2 font-medium whitespace-nowrap ${right ? "text-right" : "text-left"}`}>{children}</th>;
}

function Td({ children, right, dim, mono }: { children: React.ReactNode; right?: boolean; dim?: boolean; mono?: boolean }) {
  return (
    <td className={`px-3 py-2 ${right ? "text-right tabular-nums" : ""} ${dim ? "text-gray-400" : ""} ${mono ? "font-mono" : ""}`}>
      {children}
    </td>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-8 text-center text-xs text-gray-400">{children}</div>;
}

/* ───────────────────────── 網羅率の警告 ───────────────────────── */

export function CoverageNotice({ data }: { data: OptoutMailAnalysis }) {
  const { coverageRatio, aggregateDeliveries } = data.coverage;
  const missing = data.missingScenarios;
  const extra = data.scenariosNotInAggregate;
  if (!missing.length && (coverageRatio === null || coverageRatio >= 0.95)) return null;
  const shortfall = missing.reduce((total, item) => total + item.missingDeliveries, 0);
  return (
    <div role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900"
      style={{ border: "1px solid #FDE68A" }} data-testid="alert-delivery-coverage">
      <div className="flex items-start gap-2">
        <AlertTriangle size={14} className="mt-0.5 shrink-0" />
        <div className="min-w-0">
          <strong>顧客ごとの配信履歴は、まだ全部そろっていません。</strong>
          {coverageRatio !== null && (
            <> 集計側にもあるシナリオで見て <strong>{pct(coverageRatio)}</strong> ぶんしか取り込めていません
              {aggregateDeliveries !== null && <>（集計側 {formatNumber(aggregateDeliveries)} 通・不足 {formatNumber(shortfall)} 通）</>}。
            </>
          )}
          <div className="mt-1">
            MAのCSVはシナリオ1本ずつ手で書き出すため、書き出していないぶんは記録に入りません。
            そのぶん受信通数が実際より少なく見え、<strong>「何通目」は取得できている配信の中での順番</strong>になります。
          </div>
          {missing.length > 0 && (
            <div className="mt-2">
              <div className="font-semibold">書き出し直すと埋まるシナリオ（不足の多い順）</div>
              <ul className="mt-1 space-y-0.5">
                {missing.map((item) => (
                  <li key={item.scenarioName} className="tabular-nums break-words">
                    不足 {formatNumber(item.missingDeliveries)} 通 ／ 集計側 {formatNumber(item.deliveries)} 通
                    <span className="ml-1 font-mono text-[11px]">{item.scenarioName}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {extra.length > 0 && (
            <div className="mt-2">
              <div className="font-semibold">集計タブに出てこないシナリオ（網羅率の計算から外しています）</div>
              <ul className="mt-1 space-y-0.5">
                {extra.map((item) => (
                  <li key={item.scenarioName} className="tabular-nums break-words">
                    {formatNumber(item.deliveries)} 通
                    <span className="ml-1 font-mono text-[11px]">{item.scenarioName}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-1 text-[11px] text-amber-800/80">
                これらは個票にしか無いので、分子に足すと網羅率が100%を超えて意味が壊れます。
                比較は<strong>両方にあるシナリオだけ</strong>で行っています。
              </div>
            </div>
          )}
          <div className="mt-2 text-[11px] text-amber-800/80">
            不足の数は「集計側の通数 − 個票の通数」です。
            集計側のほうが少ないシナリオもあるため（抽出条件が違う）、マイナスは不足に数えていません。
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─────────────── ②④ どのメールの直後に解除されたか ─────────────── */

function NodeTable({ items, testId }: { items: OptoutMailNodeItem[]; testId: string }) {
  if (!items.length) return <Empty>表示できるテンプレートがありません（表示下限に届いていません）。</Empty>;
  // 既定は「主に何通目」の昇順。配信順に並ぶので、前のメールほど上に来る。
  const sorted = [...items].sort((left, right) =>
    left.medianSequence - right.medianSequence || right.events - left.events);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-xs" data-testid={testId}>
        <thead className="bg-gray-50 text-gray-500">
          <tr><Th>シナリオ</Th><Th>テンプレート</Th><Th right>配信</Th><Th right>直後に解除</Th><Th right>解除率</Th><Th right>主に何通目</Th></tr>
        </thead>
        <tbody>
          {sorted.map((item) => (
            <tr key={`${item.templateName}|${item.nodeId}`} className="border-t border-gray-100">
              <Td dim>{item.scenarioName || "—"}</Td>
              <Td><span className="break-words">{item.templateName || item.label}</span></Td>
              <Td right dim={item.events < THIN_EVIDENCE}>{formatNumber(item.events)}</Td>
              <Td right>{formatNumber(item.churned)}</Td>
              <Td right dim={item.events < THIN_EVIDENCE}>{pct(item.hazard)}</Td>
              <Td right dim>{item.medianSequence}通目</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function NodeHazard({ data }: { data: OptoutMailAnalysis }) {
  const tabs = [
    { key: "all", label: "すべての通目", items: data.nodes },
    ...data.nodesBySequence.map((group) => ({
      key: String(group.sequence), label: `${group.sequence}通目だけ`, items: group.items,
    })),
  ];
  const [active, setActive] = useState("all");
  const current = tabs.find((tab) => tab.key === active) ?? tabs[0];
  return (
    <Section testId="card-node-hazard"
      title="どのメールの直後に解除されたか"
      lead="分母はそのメールの配信件数。「直後」は解除前の最後の配信という意味です。">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="通目の絞り込み">
        {tabs.map((tab) => (
          <button key={tab.key} role="tab" aria-selected={tab.key === active} onClick={() => setActive(tab.key)}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${tab.key === active ? "bg-amber-400 text-white" : "border border-gray-200 bg-white text-gray-600"}`}
            data-testid={`tab-node-${tab.key}`}>
            {tab.label}
          </button>
        ))}
      </div>
      <div className="mt-3"><NodeTable items={current.items} testId={`table-nodes-${current.key}`} /></div>
      {data.lowVolumeNodes > 0 && (
        <p className="mt-2 text-[11px] text-gray-400">
          配信が少なく率が安定しないノード {formatNumber(data.lowVolumeNodes)} 件は表示していません。
        </p>
      )}
    </Section>
  );
}

/* ──────────────────── ③ 頻度と解除 ──────────────────── */

export function FrequencyHazard({ data }: { data: OptoutMailAnalysis }) {
  const groups = data.frequency.filter((group) => group.buckets.length > 0);
  return (
    <Section testId="card-frequency-hazard"
      title="前のメールからの間隔と解除"
      lead="同じ通目の中だけで間隔を比べています。通目をまたいで比べると、密に受け取り続けている顧客＝まだ解除していない顧客に偏り、送るほど解除が減るという逆向きの結論が出ます。">
      {groups.length === 0 ? <Empty>比較できる配信がありません。</Empty> : (
        <div className="flex flex-col gap-4">
          {groups.map((group) => (
            <div key={group.sequence} className="min-w-0">
              <h3 className="text-xs font-bold text-gray-700">{group.sequence}通目を受け取った人の中で</h3>
              <div className="mt-1.5 overflow-x-auto">
                <table className="w-full min-w-[460px] text-xs" data-testid={`table-frequency-${group.sequence}`}>
                  <thead className="bg-gray-50 text-gray-500">
                    <tr><Th>前のメールからの間隔</Th><Th right>配信</Th><Th right>直後に解除</Th><Th right>解除率</Th></tr>
                  </thead>
                  <tbody>
                    {group.buckets.map((bucket) => (
                      <tr key={bucket.bucket} className="border-t border-gray-100">
                        <Td>{bucket.label}</Td>
                        <Td right dim={bucket.events < THIN_EVIDENCE}>{formatNumber(bucket.events)}</Td>
                        <Td right>{formatNumber(bucket.churned)}</Td>
                        <Td right dim={bucket.events < THIN_EVIDENCE}>{pct(bucket.hazard)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-3 text-[11px] leading-5 text-gray-400">
        間隔の差にはシナリオの中身の差が混ざるため、この表だけで最適な間隔は決められません。
      </p>
    </Section>
  );
}

/* ─────────────── オプトアウト側の一致と、外した一括処理 ─────────────── */

export function MatchNotice({ data }: { data: OptoutMailAnalysis }) {
  const { optoutCustomers, matchedOptoutCustomers, excludedBulkOptouts, bulkOptoutDates, scenarioKind } = data.coverage;
  if (!optoutCustomers) return null;
  const matched = optoutCustomers > 0 ? matchedOptoutCustomers / optoutCustomers : 0;
  return (
    <section className="bg-white rounded-xl p-4 md:p-5 min-w-0" style={CARD} data-testid="card-optout-match">
      <h2 className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
        <Info size={14} className="text-gray-400" />この集計が見ている範囲
      </h2>
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div>
          <div className="text-gray-400">オプトアウトした顧客</div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums">{formatNumber(optoutCustomers)}<span className="ml-1 text-xs font-normal text-gray-400">人</span></div>
        </div>
        <div>
          <div className="text-gray-400">うち配信履歴にいる人</div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums">{formatNumber(matchedOptoutCustomers)}<span className="ml-1 text-xs font-normal text-gray-400">人</span></div>
        </div>
        <div>
          <div className="text-gray-400">突き合わせられた割合</div>
          <div className={`mt-0.5 text-lg font-semibold tabular-nums ${matched < 0.5 ? "text-amber-700" : ""}`}>{pct(matched)}</div>
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-5 text-gray-500">
        以降の率は<strong>この{formatNumber(matchedOptoutCustomers)}人だけ</strong>が対象です（残りは配信履歴に記録がありません）。
      </p>
      {excludedBulkOptouts > 0 && (
        <p className="mt-1.5 text-[11px] leading-5 text-amber-800" data-testid="text-bulk-excluded">
          <strong>{bulkOptoutDates.map((date) => date.replaceAll("-", "/")).join("・")} のオプトアウト {formatNumber(excludedBulkOptouts)}件を除外。</strong>
          その日の配信数の5〜8倍の解除で、配信への反応では説明がつかないためです（名簿の一括処理とみています）。
        </p>
      )}
    </section>
  );
}

/* ───────────────────── 一斉配信の反応 ───────────────────── */

function BlastCard({ item }: { item: OptoutBlastResponse }) {
  const max = Math.max(1, ...item.daily.map((day) => day.optouts));
  return (
    <div className="min-w-0" data-testid={`blast-${item.scenarioName}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-gray-800 break-words">{item.scenarioName}</h3>
        <span className="text-[11px] text-gray-400 tabular-nums">
          {item.sendFrom.replaceAll("-", "/")}〜{item.sendTo.replaceAll("-", "/")} ／ {formatNumber(item.deliveries)}通・{formatNumber(item.customers)}人
        </span>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-3 rounded-lg bg-gray-50 px-3 py-2 text-xs">
        <div><div className="text-gray-400">配信4日間の解除</div><div className="mt-0.5 text-base font-bold tabular-nums text-gray-900">{formatNumber(item.windowOptouts)}</div></div>
        <div><div className="text-gray-400">平常なら</div><div className="mt-0.5 text-base font-bold tabular-nums text-gray-400">{formatNumber(item.expectedOptouts)}</div></div>
        <div><div className="text-gray-400">超過／配信数</div><div className="mt-0.5 text-base font-bold tabular-nums text-gray-900">{formatNumber(item.excessOptouts)}<span className="ml-1 text-xs font-normal text-gray-500">{pct(item.excessRate)}</span></div></div>
      </div>
      <table className="mt-3 w-full text-xs">
        <thead className="text-gray-400">
          <tr>
            <th className="py-1 pr-3 text-left font-medium whitespace-nowrap">日付</th>
            <th className="py-1 text-left font-medium">解除件数（基準 {formatNumber(item.baselineDaily)}件/日）</th>
            <th className="py-1 pl-3 text-right font-medium">件</th>
          </tr>
        </thead>
        <tbody>
          {item.daily.map((day) => (
            <tr key={day.date} className={`border-t border-gray-100 ${day.offset === 0 ? "bg-amber-50/60 font-semibold" : ""}`}>
              <td className="py-1.5 pr-3 whitespace-nowrap tabular-nums text-gray-600">
                {day.date.slice(5).replaceAll("-", "/")}
                <span className="ml-1.5 text-gray-400">{day.offset === 0 ? "配信日" : day.offset > 0 ? `+${day.offset}` : day.offset}</span>
              </td>
              <td className="w-full py-1.5">
                <div className="relative h-4">
                  <div className="h-4 rounded-sm" style={{
                    width: `${Math.max(2, (day.optouts / max) * 100)}%`,
                    background: day.offset === 0 ? BAR : BAR_THIN,
                  }} />
                  {/* 平常日の水準。これを超えたぶんが配信の影響 */}
                  <div className="absolute inset-y-0 w-px bg-gray-400"
                    style={{ left: `${Math.min(100, (item.baselineDaily / max) * 100)}%` }} aria-hidden />
                </div>
              </td>
              <td className="py-1.5 pl-3 text-right tabular-nums text-gray-700">{formatNumber(day.optouts)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BlastResponses({ data }: { data: OptoutMailAnalysis }) {
  if (!data.blasts.length) return null;
  return (
    <Section
      title="一斉配信への反応"
      lead="配信日を0日目にした前3日〜後7日の解除件数。縦線は配信前28日の中央値。"
      testId="card-optout-blasts"
    >
      <div className="grid grid-cols-1 gap-8 2xl:grid-cols-2">
        {data.blasts.map((item) => <BlastCard key={item.scenarioName} item={item} />)}
      </div>
    </Section>
  );
}

/* ───────────────── シナリオの一覧と種別の根拠 ───────────────── */

export function ScenarioList({ data }: { data: OptoutMailAnalysis }) {
  const [open, setOpen] = useState(false);
  if (!data.scenarios.length) return null;
  const blast = data.scenarios.filter((item) => item.kind === "blast");
  const step = data.scenarios.filter((item) => item.kind === "step");
  const sum = (items: MaScenarioSummary[]) => items.reduce((total, item) => total + item.deliveries, 0);
  return (
    <section className="bg-white rounded-xl p-4 md:p-5 min-w-0" style={CARD} data-testid="card-scenario-list">
      <button className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setOpen(!open)} data-testid="button-toggle-scenarios">
        <h2 className="text-sm font-bold text-gray-900">シナリオの内訳（{data.scenarios.length}本）</h2>
        <span className="text-xs text-gray-400">
          一斉 {formatNumber(sum(blast))}通 ／ ステップ {formatNumber(sum(step))}通　{open ? "閉じる" : "開く"}
        </span>
      </button>
      {open && (
        <>
          <p className="mt-2 text-[11px] leading-5 text-gray-500">
            <strong>データに種別のフラグはありません。</strong>配信日の広がりで分けています（3日以内に収まれば一斉配信）。
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead className="bg-gray-50 text-gray-500">
                <tr><Th>種別</Th><Th>シナリオ</Th><Th right>配信</Th><Th right>顧客</Th><Th right>通/人</Th><Th right>ノード</Th><Th right>期間</Th><Th>配信日</Th></tr>
              </thead>
              <tbody>
                {data.scenarios.map((item) => (
                  <tr key={item.scenarioName} className="border-t border-gray-100">
                    <Td>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] ${item.kind === "blast" ? "bg-amber-50 text-amber-800" : "bg-gray-100 text-gray-600"}`}>
                        {item.kind === "blast" ? "一斉" : "ステップ"}
                      </span>
                    </Td>
                    <Td>{item.scenarioName}</Td>
                    <Td right>{formatNumber(item.deliveries)}</Td>
                    <Td right>{formatNumber(item.customers)}</Td>
                    <Td right dim>{item.perCustomer.toFixed(2)}</Td>
                    <Td right dim>{formatNumber(item.nodes)}</Td>
                    <Td right dim>{formatNumber(item.spanDays)}日</Td>
                    <Td dim>{item.firstDate.replaceAll("-", "/")}〜{item.lastDate.replaceAll("-", "/")}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/* ──────────── この集計の前提（これまで画面に出ていなかった） ──────────── */

/**
 * `notes` はサーバ側が条件に応じて組み立てている読み方の前提。
 * 画面のどこにも出ていなかったため、率だけが独り歩きしていた。
 * 常に開いておくと縦に長くなるので折りたたみにし、件数は閉じていても見えるようにする。
 */
export function AnalysisNotes({ data }: { data: OptoutMailAnalysis }) {
  if (!data.notes.length) return null;
  return (
    <details className="bg-white rounded-xl px-4 md:px-6 py-3" style={CARD} data-testid="card-analysis-notes">
      <summary className="cursor-pointer text-sm font-bold text-gray-900">
        この集計の前提と読み方（{formatNumber(data.notes.length)}件）
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] leading-5 text-gray-500" data-testid="list-mail-notes">
        {data.notes.map((note, index) => <li key={index} className="break-words">{note}</li>)}
      </ul>
    </details>
  );
}

/* ──────────────────── まとめて差し込む ──────────────────── */

export function OptoutMailBlocks({ data }: { data: OptoutMailAnalysis }) {
  return (
    <>
      <CoverageNotice data={data} />
      <MatchNotice data={data} />
      {/* 通目別の解除率は、初回配信月で束ねたコホートの合算で見る。
          範囲の開示のすぐ後に置く。 */}
      <OptoutMonthCohorts data={data} />
      <ScenarioList data={data} />
      <BlastResponses data={data} />
      <NodeHazard data={data} />
      <FrequencyHazard data={data} />
      <AnalysisNotes data={data} />
    </>
  );
}
