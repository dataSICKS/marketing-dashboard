import { useMemo, useState } from "react";
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from "recharts";
import type { OptoutMailAnalysis, OptoutMailMonthCohort } from "@workspace/api-client-react";
import { AlertTriangle } from "lucide-react";
import { formatNumber } from "@/lib/format";

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };

/** 件数の色。コントラスト 4.5:1 なので、ラベルなしでも面として読める。 */
const MARK = "#3A7E99";
/** 率の色。メルマガ分析のオプトアウト系列と揃えてある。 */
const RATE = "#EF4444";
/**
 * ヒートマップの濃淡。**単一色相で明→暗**（量の表現なので順序尺度）。
 * 明端のコントラストが 2:1 を下回ると面として見えなくなるため、薄い側は #8FBBCE で止めている。
 */
const RAMP = ["#8FBBCE", "#64A0BA", "#3F82A0", "#27607A", "#123B4D"] as const;
/** 濃い3段は白文字でないと読めない。 */
const RAMP_INK = ["#0F2A35", "#0F2A35", "#FFFFFF", "#FFFFFF", "#FFFFFF"] as const;

/** その月の末日からこの日数が経っていないコホートは、解除する時間がまだ短い。 */
const MATURE_DAYS = 90;
/** この人数に届かないコホートは率が暴れるので、折れ線には出さず表だけに残す。 */
const MIN_COHORT = 200;
/** セルの到達人数がこれ未満なら色を塗らず、灰色の数字だけにする。 */
const CELL_MIN_REACHED = 100;
/** 表に出す通目の上限。これを超える通目は到達人数が一桁まで落ちる。 */
const MAX_SEQUENCE_COLUMNS = 12;
/**
 * 合算したときに「率として読める」と言える到達人数。
 *
 * 1ヶ月のコホートは解除がどの通目も一桁しかなく、1人動くだけで率が0.5ポイント動く。
 * 配信設計の評価に使うなら月を合算して母数を作る必要がある。合算してもここに届かない
 * 通目は、色を落として根拠が弱いと分かるようにする。
 */
const POOLED_MIN_REACHED = 500;

const pct = (value: number) => `${(value * 100).toFixed(2)}%`;
const monthLabel = (month: string) => month.replace("-", "/");
const shortMonth = (month: string) => `${month.slice(2, 4)}/${month.slice(5, 7)}`;

const bucketOf = (cohort: OptoutMailMonthCohort, sequence: number) =>
  cohort.sequence.find((item) => item.sequence === sequence);

function MonthTooltip({ active, payload, isRate }: {
  active?: boolean; payload?: Array<{ payload: OptoutMailMonthCohort }>; isRate: boolean;
}) {
  if (!active || !payload?.length) return null;
  const c = payload[0].payload;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-sm">
      <div className="font-semibold text-gray-800">{monthLabel(c.cohortMonth)} に初回配信</div>
      <div className="mt-1 tabular-nums text-gray-600">
        {isRate
          ? <>解除 {formatNumber(c.optouts)} 人 ÷ {formatNumber(c.customers)} 人 → {pct(c.optoutRate)}</>
          : <>コホート {formatNumber(c.customers)} 人（解除 {formatNumber(c.optouts)} 人）</>}
      </div>
      {c.observedDays < MATURE_DAYS && (
        <div className="tabular-nums text-amber-700">経過 {formatNumber(c.observedDays)} 日・まだ伸びます</div>
      )}
    </div>
  );
}

function SequenceTooltip({ active, payload, label }: {
  active?: boolean; label?: unknown;
  payload?: Array<{ payload: { sequence: number; reached: number; churned: number; hazard: number } }>;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-sm">
      <div className="font-semibold text-gray-800">{String(label)}通目</div>
      <div className="mt-1 tabular-nums text-gray-600">
        到達 {formatNumber(p.reached)} 人のうち {formatNumber(p.churned)} 人 → {pct(p.hazard)}
      </div>
    </div>
  );
}

const AXIS = { stroke: "#D1D5DB", fontSize: 10, tickLine: false, axisLine: false } as const;

/** コホート人数。件数は棒。 */
function CohortSizeChart({ cohorts }: { cohorts: OptoutMailMonthCohort[] }) {
  return (
    <div style={{ height: 240 }} data-testid="chart-cohort-size">
      <ResponsiveContainer width="100%" height="100%" debounce={0}>
        <BarChart data={cohorts} margin={{ top: 12, right: 8, left: 0, bottom: 8 }} barCategoryGap="22%">
          <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" vertical={false} />
          <XAxis dataKey="cohortMonth" {...AXIS} interval={0} tickFormatter={shortMonth} />
          <YAxis {...AXIS} width={48} allowDecimals={false} tickFormatter={(v) => formatNumber(v as number)} />
          <Tooltip content={<MonthTooltip isRate={false} />} cursor={{ fill: "rgba(0,0,0,0.04)" }} isAnimationActive={false} />
          <Bar dataKey="customers" name="コホート人数" fill={MARK} maxBarSize={40} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** 解除率。率は折れ線。人数とは軸が違うので別のチャートにしている（2軸にはしない）。 */
function CohortRateChart({ cohorts }: { cohorts: OptoutMailMonthCohort[] }) {
  return (
    <div style={{ height: 240 }} data-testid="chart-cohort-rate">
      <ResponsiveContainer width="100%" height="100%" debounce={0}>
        <LineChart data={cohorts} margin={{ top: 12, right: 8, left: 0, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" vertical={false} />
          <XAxis dataKey="cohortMonth" {...AXIS} interval={0} tickFormatter={shortMonth} />
          <YAxis {...AXIS} width={48} tickFormatter={(v) => `${((v as number) * 100).toFixed(1)}%`} />
          <Tooltip content={<MonthTooltip isRate />} isAnimationActive={false} />
          <Line type="monotone" dataKey="optoutRate" name="解除率" stroke={RATE} strokeWidth={2}
            dot={{ r: 4, fill: RATE, stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 6 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** 月ごとの小さな折れ線。系列を1本に保てるので、月の識別を色に頼らない。 */
function HazardSparkChart({ cohort }: { cohort: OptoutMailMonthCohort }) {
  const points = cohort.sequence.filter((item) => item.sequence <= MAX_SEQUENCE_COLUMNS);
  return (
    <div className="min-w-0" data-testid={`spark-${cohort.cohortMonth}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <h3 className="text-xs font-bold text-gray-700">{monthLabel(cohort.cohortMonth)}</h3>
        <span className="text-[11px] tabular-nums text-gray-400">
          {formatNumber(cohort.customers)}人 ／ 解除 {pct(cohort.optoutRate)}
          {cohort.observedDays < MATURE_DAYS && <span className="ml-1 text-amber-700">未成熟</span>}
        </span>
      </div>
      <div style={{ height: 130 }}>
        <ResponsiveContainer width="100%" height="100%" debounce={0}>
          <LineChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" vertical={false} />
            <XAxis dataKey="sequence" {...AXIS} interval={0} />
            <YAxis {...AXIS} width={40} tickFormatter={(v) => `${((v as number) * 100).toFixed(1)}%`} />
            <Tooltip content={<SequenceTooltip />} isAnimationActive={false} />
            <Line type="monotone" dataKey="hazard" name="解除率" stroke={MARK} strokeWidth={2}
              dot={{ r: 4, fill: MARK, stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 6 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

interface PooledBucket { sequence: number; reached: number; churned: number; hazard: number }

/**
 * 選んだ月のコホートを合算する。
 *
 * **到達人数と解除人数を足してから割る**（月ごとの率を平均しない）。小さいコホートの
 * 跳ねた率が、大きいコホートと同じ重みで効いてしまうのを避けるため。
 */
function poolCohorts(cohorts: OptoutMailMonthCohort[]) {
  const reached = new Map<number, number>();
  const churned = new Map<number, number>();
  let customers = 0;
  let optouts = 0;
  let sameDay = 0;
  for (const cohort of cohorts) {
    customers += cohort.customers;
    optouts += cohort.optouts;
    sameDay += cohort.sameDayOptouts;
    for (const bucket of cohort.sequence) {
      reached.set(bucket.sequence, (reached.get(bucket.sequence) ?? 0) + bucket.reached);
      churned.set(bucket.sequence, (churned.get(bucket.sequence) ?? 0) + bucket.churned);
    }
  }
  const sequence: PooledBucket[] = [...reached.keys()]
    .sort((a, b) => a - b)
    .filter((position) => position <= MAX_SEQUENCE_COLUMNS)
    .map((position) => {
      const at = reached.get(position) ?? 0;
      const lost = churned.get(position) ?? 0;
      return { sequence: position, reached: at, churned: lost, hazard: at > 0 ? lost / at : 0 };
    });
  return { customers, optouts, sameDay, sequence };
}

function PooledTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: PooledBucket }> }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-sm">
      <div className="font-semibold text-gray-800">{p.sequence}通目</div>
      <div className="mt-1 tabular-nums text-gray-600">
        到達 {formatNumber(p.reached)} 人のうち {formatNumber(p.churned)} 人が解除 → {pct(p.hazard)}
      </div>
      {p.reached < POOLED_MIN_REACHED && (
        <div className="text-amber-700">到達{formatNumber(POOLED_MIN_REACHED)}人未満・根拠が弱い</div>
      )}
    </div>
  );
}

function PooledHazard({ cohorts, months }: { cohorts: OptoutMailMonthCohort[]; months: string[] }) {
  const pooled = useMemo(() => poolCohorts(cohorts), [cohorts]);
  if (pooled.customers === 0) {
    return <Empty>月を1つ以上選んでください。</Empty>;
  }
  return (
    <>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div>
          <dt className="text-gray-400">選んだコホート</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums">{formatNumber(months.length)}<span className="ml-1 text-xs font-normal text-gray-400">ヶ月</span></dd>
        </div>
        <div>
          <dt className="text-gray-400">顧客</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums">{formatNumber(pooled.customers)}<span className="ml-1 text-xs font-normal text-gray-400">人</span></dd>
        </div>
        <div>
          <dt className="text-gray-400">解除</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums">{formatNumber(pooled.optouts)}<span className="ml-1 text-xs font-normal text-gray-400">人</span></dd>
        </div>
        <div>
          <dt className="text-gray-400">解除率</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums">{pct(pooled.optouts / pooled.customers)}</dd>
        </div>
      </dl>
      <div className="mt-3" style={{ height: 240 }} data-testid="chart-pooled-hazard">
        <ResponsiveContainer width="100%" height="100%" debounce={0}>
          <BarChart data={pooled.sequence} margin={{ top: 12, right: 8, left: 0, bottom: 8 }} barCategoryGap="22%">
            <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" vertical={false} />
            <XAxis dataKey="sequence" {...AXIS} interval={0} tickFormatter={(v) => `${v}通目`} />
            <YAxis {...AXIS} width={48} tickFormatter={(v) => `${((v as number) * 100).toFixed(1)}%`} />
            <Tooltip content={<PooledTooltip />} cursor={{ fill: "rgba(0,0,0,0.04)" }} isAnimationActive={false} />
            <Bar dataKey="hazard" name="解除率" maxBarSize={44} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {pooled.sequence.map((bucket) => (
                <Cell key={bucket.sequence} fill={bucket.reached < POOLED_MIN_REACHED ? "#C7DCE4" : MARK} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[420px] text-xs" data-testid="table-pooled-hazard">
          <thead className="bg-gray-50 text-gray-500">
            <tr>
              <th className="px-3 py-2 text-left font-medium">通目</th>
              <th className="px-3 py-2 text-right font-medium">到達</th>
              <th className="px-3 py-2 text-right font-medium">直後に解除</th>
              <th className="px-3 py-2 text-right font-medium">解除率</th>
            </tr>
          </thead>
          <tbody>
            {pooled.sequence.map((bucket) => {
              const weak = bucket.reached < POOLED_MIN_REACHED;
              return (
                <tr key={bucket.sequence} className="border-t border-gray-100" data-testid={`pooled-row-${bucket.sequence}`}>
                  <td className="px-3 py-2">{bucket.sequence}通目</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${weak ? "text-gray-400" : ""}`}>{formatNumber(bucket.reached)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(bucket.churned)}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${weak ? "text-gray-400" : ""}`}>{pct(bucket.hazard)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] leading-5 text-gray-400">
        解除推定日が初回配信日と同じ{formatNumber(pooled.sameDay)}人は、どの通目にも入れていません（同じ日の中の前後が分からないため）。
        到達{formatNumber(POOLED_MIN_REACHED)}人未満の通目は棒を薄く・数字を灰色にしています。
      </p>
    </>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-8 text-center text-xs text-gray-400">{children}</div>;
}

function MatrixCell({ cohort, sequence, max }: { cohort: OptoutMailMonthCohort; sequence: number; max: number }) {
  const bucket = bucketOf(cohort, sequence);
  if (!bucket || bucket.reached === 0) {
    return <td className="px-2 py-1.5 text-center text-gray-300">—</td>;
  }
  const weak = bucket.reached < CELL_MIN_REACHED;
  const step = max > 0 ? Math.min(RAMP.length - 1, Math.floor((bucket.hazard / max) * RAMP.length)) : 0;
  const filled = !weak && bucket.churned > 0;
  return (
    <td className="px-1 py-1" title={`${sequence}通目 ／ 到達 ${formatNumber(bucket.reached)} 人のうち ${formatNumber(bucket.churned)} 人が解除`}>
      <div className="rounded px-1.5 py-1 text-center tabular-nums"
        style={filled
          ? { background: RAMP[step], color: RAMP_INK[step] }
          : { background: "transparent", color: weak ? "#9CA3AF" : "#4B5563" }}>
        <div className="text-[11px] font-semibold leading-4">{pct(bucket.hazard)}</div>
        <div className="text-[10px] leading-3 opacity-70">{bucket.churned}/{formatNumber(bucket.reached)}</div>
      </div>
    </td>
  );
}

export function OptoutMonthCohorts({ data }: { data: OptoutMailAnalysis }) {
  const cohorts = data.monthCohorts.filter((cohort) => cohort.customers > 0);
  // 既定は全月。月を外せるようにしているのは、シナリオを入れ替えた前後で分けて見たいため。
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const selected = cohorts.filter((cohort) => !excluded.has(cohort.cohortMonth));
  const toggle = (month: string) => setExcluded((current) => {
    const next = new Set(current);
    if (next.has(month)) next.delete(month); else next.add(month);
    return next;
  });
  if (cohorts.length === 0) {
    return (
      <section className="bg-white rounded-xl p-8 text-center text-xs text-gray-400" style={CARD} data-testid="card-month-cohorts-empty">
        初回配信月で束ねられる顧客がいません。
      </section>
    );
  }
  const columns = Array.from(
    { length: Math.min(MAX_SEQUENCE_COLUMNS, Math.max(...cohorts.map((c) => c.sequence.length))) },
    (_, index) => index + 1,
  );
  // 色の段は、母数が足りているセルの最大値で決める。母数の薄いセルの跳ねた率で
  // 全体が白っぽくなるのを避けるため。
  const max = Math.max(0, ...cohorts.flatMap((cohort) =>
    cohort.sequence.filter((item) => item.reached >= CELL_MIN_REACHED).map((item) => item.hazard)));
  const sparks = cohorts.filter((cohort) => cohort.customers >= MIN_COHORT);
  const immature = cohorts.filter((cohort) => cohort.observedDays < MATURE_DAYS).map((c) => monthLabel(c.cohortMonth));
  const totalSameDay = cohorts.reduce((sum, c) => sum + c.sameDayOptouts, 0);
  const totalNoHistory = cohorts.reduce((sum, c) => sum + c.noHistoryOptouts, 0);

  return (
    <>
      <section className="bg-white rounded-xl p-4 md:p-6 min-w-0" style={CARD} data-testid="card-month-cohorts">
        <h2 className="text-sm font-bold text-gray-900">初回配信月ごとのコホート</h2>
        <p className="mt-0.5 text-xs leading-5 text-gray-400">
          同じ月に配信が始まった顧客だけを束ねています。送っているシナリオも頻度も時期で変わるため、
          全期間をまとめると配信が始まった時期の違いが混ざります。人数と率は軸が違うので別のグラフにしています。
        </p>
        <div className="mt-3 grid grid-cols-1 xl:grid-cols-2 gap-4 md:gap-5">
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-gray-700">コホート人数</h3>
            <CohortSizeChart cohorts={cohorts} />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-gray-700">解除率（コホート人数を分母）</h3>
            <CohortRateChart cohorts={cohorts} />
          </div>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-xs" data-testid="table-month-cohorts">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-3 py-2 text-left font-medium whitespace-nowrap">初回配信月</th>
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">コホート</th>
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">解除</th>
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">解除率</th>
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">うち同日</th>
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">解除までの日数（中央）</th>
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">経過日数</th>
              </tr>
            </thead>
            <tbody>
              {cohorts.map((cohort) => (
                <tr key={cohort.cohortMonth} className="border-t border-gray-100" data-testid={`row-month-${cohort.cohortMonth}`}>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {monthLabel(cohort.cohortMonth)}
                    {cohort.observedDays < MATURE_DAYS && (
                      <span className="ml-1 rounded bg-amber-50 px-1 py-0.5 text-[10px] text-amber-700">未成熟</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(cohort.customers)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(cohort.optouts)}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${cohort.customers < MIN_COHORT ? "text-gray-400" : ""}`}>
                    {pct(cohort.optoutRate)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-500">{formatNumber(cohort.sameDayOptouts)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-500">
                    {cohort.medianDaysToOptout == null ? "—" : `${formatNumber(cohort.medianDaysToOptout)}日`}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-400">{formatNumber(cohort.observedDays)}日</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="mt-3 list-disc space-y-1 pl-4 text-[11px] leading-5 text-gray-400">
          <li>
            <strong>月をまたいだ解除率の比較はできません。</strong>新しい月は解除するまでの時間がまだ短いため、必ず低く出ます。
            「経過日数」はその月の末日から集計日までの日数です。
            {immature.length > 0 && <>　経過{MATURE_DAYS}日未満：{immature.join("・")}。</>}
          </li>
          <li>{formatNumber(MIN_COHORT)}人未満のコホートは解除率を灰色にしています。1人動くだけで率が大きく振れる範囲です。</li>
          <li>
            「うち同日」は解除推定日が初回配信日と同じ人（計{formatNumber(totalSameDay)}人）。
            解除日は日次の購読状態の変化から推定した日付で操作日時ではないため、同じ日の中の前後が分かりません。
            下の通目別には入れていません。
            {totalNoHistory > 0 && <>　記録上の初回配信より前に解除が立っている人{formatNumber(totalNoHistory)}人も同様に外しています。</>}
          </li>
        </ul>
      </section>

      <section className="bg-white rounded-xl p-4 md:p-6 min-w-0" style={CARD} data-testid="card-pooled-hazard">
        <h2 className="text-sm font-bold text-gray-900">選んだコホートを合算した「何通目で解除されやすいか」</h2>
        <p className="mt-0.5 text-xs leading-5 text-gray-400">
          <strong>配信設計を評価するならここを見てください。</strong>1ヶ月のコホートは解除がどの通目も一桁しかなく、
          1人動くだけで率が大きく振れます。月を合算して母数を作り、月別の表（下）で「その形が毎月同じか」を確かめる、
          という順番で読むのが安全です。到達人数と解除人数を足してから割っています（月ごとの率は平均しません）。
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-1.5" data-testid="filter-cohort-months">
          <span className="text-xs text-gray-500">含めるコホート</span>
          {cohorts.map((cohort) => {
            const on = !excluded.has(cohort.cohortMonth);
            return (
              <button key={cohort.cohortMonth} onClick={() => toggle(cohort.cohortMonth)}
                data-testid={`chip-month-${cohort.cohortMonth}`}
                title={`${formatNumber(cohort.customers)}人${cohort.observedDays < MATURE_DAYS ? "・未成熟" : ""}`}
                className={`rounded-lg border px-2 py-1 text-[11px] tabular-nums ${
                  on ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-400"}`}>
                {monthLabel(cohort.cohortMonth)}
                {cohort.observedDays < MATURE_DAYS && <span className="ml-0.5">*</span>}
              </button>
            );
          })}
          <button onClick={() => setExcluded(new Set())} className="ml-1 text-[11px] text-amber-700 underline" data-testid="button-months-all">すべて</button>
          <button
            onClick={() => setExcluded(new Set(cohorts.filter((c) => c.observedDays < MATURE_DAYS).map((c) => c.cohortMonth)))}
            className="text-[11px] text-amber-700 underline" data-testid="button-months-mature">未成熟を外す</button>
        </div>
        <p className="mt-1 text-[11px] text-gray-400">* は経過{MATURE_DAYS}日未満のコホート。後ろの通目まで到達していないため、合算すると右端の母数だけが薄くなります。</p>
        <div className="mt-3">
          <PooledHazard cohorts={selected} months={selected.map((cohort) => cohort.cohortMonth)} />
        </div>
      </section>

      <section className="bg-white rounded-xl p-4 md:p-6 min-w-0" style={CARD} data-testid="card-month-sequence-matrix">
        <h2 className="text-sm font-bold text-gray-900">初回配信月 × 何通目で解除されたか</h2>
        <p className="mt-0.5 text-xs leading-5 text-gray-400">
          行が初回配信月、列が通目。セルは「その通数まで受け取った人を分母にした、その通で解除する率」で、
          下の小さい数字は <span className="tabular-nums">解除／到達</span> です。色が濃いほど率が高く、
          到達{formatNumber(CELL_MIN_REACHED)}人未満のセルは色を塗らず灰色の数字だけにしています。
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-xs" style={{ minWidth: 120 + columns.length * 64 }} data-testid="table-sequence-matrix">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-3 py-2 text-left font-medium whitespace-nowrap">初回配信月</th>
                {columns.map((sequence) => (
                  <th key={sequence} className="px-1 py-2 text-center font-medium whitespace-nowrap">{sequence}通目</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cohorts.map((cohort) => (
                <tr key={cohort.cohortMonth} className="border-t border-gray-100" data-testid={`matrix-row-${cohort.cohortMonth}`}>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    <div>{monthLabel(cohort.cohortMonth)}</div>
                    <div className="text-[10px] tabular-nums text-gray-400">{formatNumber(cohort.customers)}人</div>
                  </td>
                  {columns.map((sequence) => (
                    <MatrixCell key={sequence} cohort={cohort} sequence={sequence} max={max} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {columns.length >= MAX_SEQUENCE_COLUMNS && (
          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-5 text-gray-400">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" />
            {MAX_SEQUENCE_COLUMNS}通目までを表示しています。これより後は到達人数が一桁まで落ちるため、率として読めません。
          </p>
        )}
      </section>

      {sparks.length > 0 && (
        <section className="bg-white rounded-xl p-4 md:p-6 min-w-0" style={CARD} data-testid="card-month-sequence-sparks">
          <h2 className="text-sm font-bold text-gray-900">コホートごとの解除率のかたち</h2>
          <p className="mt-0.5 text-xs leading-5 text-gray-400">
            同じ縦軸で月ごとに並べています。1枚に{formatNumber(MIN_COHORT)}人以上のコホートだけを出し、
            線は1本に保っています（月を色で見分けさせないため）。立ち上がりに集中しているのか、
            特定の通目に山があるのかを、月をまたいで見比べてください。
          </p>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {sparks.map((cohort) => <HazardSparkChart key={cohort.cohortMonth} cohort={cohort} />)}
          </div>
        </section>
      )}
    </>
  );
}
