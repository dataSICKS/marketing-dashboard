import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetLtvOptoutAnalysis, useRefreshLtvOptoutAnalysis, getGetLtvOptoutAnalysisQueryKey,
  useGetOptoutMailAnalysis, getGetOptoutMailAnalysisQueryKey,
} from "@workspace/api-client-react";
import type {
  GetLtvOptoutAnalysisParams, GetOptoutMailAnalysisParams, GetOptoutMailAnalysisScenarioKind,
  LtvOptoutCustomerMailStatus, LtvOptoutAnalysis, OptoutMailAnalysis,
} from "@workspace/api-client-react";
import { RefreshCw, AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { MonthDistributionChart } from "@/components/LtvOptoutCharts";
import { OptoutMailBlocks } from "@/components/OptoutMailBlocks";
import { formatNumber, formatDate } from "@/lib/format";
import { recentDateRange } from "@/lib/default-date-range";
import EfoDateRangePicker from "@/components/EfoDateRangePicker";
import { toOptoutCalendarRange, fromOptoutCalendarRange } from "@/lib/ltv-optout-date-range";

const YELLOW = "#FBBF24";
const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };

const MAIL_STATUS: Record<LtvOptoutCustomerMailStatus, { label: string; desc: string }> = {
  history_incomplete: { label: "履歴が不完全", desc: "解除前日までの配信記録はありますが、取得できている配信履歴は一部期間・一部シナリオのみのため、実際の配信数はこれより多い可能性があります。" },
  same_day_only: { label: "同日の配信のみ", desc: "解除推定日と同じ日の配信記録のみです。同日内の前後関係が分からないため、解除前に届いたかは判定できません。" },
  outside_period: { label: "配信履歴の期間外", desc: "解除推定日が配信履歴の取得期間外です。記録がある分の通数は表示しますが、解除前の配信全体を網羅するものではありません。" },
  no_matching_history: { label: "該当する記録なし", desc: "取得期間内にこの顧客の配信完了記録が見つかりません。0通だったとは限りません（対象外シナリオや取得漏れの可能性）。" },
  unavailable: { label: "配信履歴を取得不可", desc: "配信履歴データを取得できなかったため判定できません。" },
};

const PAGE_SIZES = [25, 50, 100];

interface Draft { monthFrom: string; monthTo: string; optoutFrom: string; optoutTo: string; customerCode: string }
const EMPTY: Draft = { monthFrom: "", monthTo: "", optoutFrom: "", optoutTo: "", customerCode: "" };
function defaultFilters(): Draft {
  const { from, to } = recentDateRange(new Date(), "-");
  return { ...EMPTY, optoutFrom: from, optoutTo: to };
}

const nn = (v: number | null | undefined) => (v == null ? "判定不可" : formatNumber(v));
const dateText = (v: string | null | undefined) => (v ? v.replace(/-/g, "/") : "不明");
const snapshotIsOld = (stamp: string | undefined) => !!stamp && Date.now() - Date.parse(stamp) >= 600_000;

function SnapshotStatus({ customerStamp, deliveryStamp }: { customerStamp?: string; deliveryStamp?: string }) {
  const [, updateClock] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => updateClock((value) => value + 1), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const stamps = [customerStamp, deliveryStamp].filter((stamp): stamp is string => !!stamp);
  if (!stamps.length) return null;
  const old = stamps.some(snapshotIsOld);
  const stampText = (stamp: string) => new Date(stamp).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", hour12: false });
  return (
    <div className={`text-xs leading-5 ${old ? "text-amber-800" : "text-gray-500"}`} role="status" data-testid="snapshot-status">
      <div>データ取得日時：{stampText(customerStamp ?? deliveryStamp!)}（日本時間）
        {customerStamp && deliveryStamp && customerStamp !== deliveryStamp && <span> ／ 配信別分析：{stampText(deliveryStamp)}</span>}
      </div>
      {old && <div>前回取得分を表示しています。新しいデータは取得後に自動反映します。更新できない状態が続いた場合は取得エラーを表示します。</div>}
    </div>
  );
}

export default function LtvOptoutsPage() {
  useEffect(() => {
    const previous = document.title;
    document.title = "メルマガ解除分析";
    return () => { document.title = previous; };
  }, []);
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<Draft>(defaultFilters);
  const [customerInput, setCustomerInput] = useState("");
  const [composing, setComposing] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const changeFilters = (patch: Partial<Draft>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  };
  useEffect(() => {
    if (composing) return;
    const timer = window.setTimeout(() => {
      const customerCode = customerInput.trim();
      setFilters((current) => current.customerCode === customerCode ? current : { ...current, customerCode });
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [customerInput, composing]);

  const params: GetLtvOptoutAnalysisParams = {
    ...(filters.monthFrom && { monthFrom: filters.monthFrom }),
    ...(filters.monthTo && { monthTo: filters.monthTo }),
    ...(filters.optoutFrom && { optoutFrom: filters.optoutFrom }),
    ...(filters.optoutTo && { optoutTo: filters.optoutTo }),
    ...(filters.customerCode && { customerCode: filters.customerCode }),
    page, pageSize,
  };
  const query = useGetLtvOptoutAnalysis(params, {
    query: {
      queryKey: getGetLtvOptoutAnalysisQueryKey(params), staleTime: 300000, refetchOnWindowFocus: false,
      refetchInterval: (q) => snapshotIsOld(q.state.data?.sources.fetchedAt) ? 15_000 : 300_000,
    },
  });
  // 配信×解除の分析は上の絞り込みの影響を受けない（全体の傾向を見るもの）ので、別の問い合わせにする。
  // 片方が落ちてももう片方は表示できる。
  //
  // 既定をステップ配信だけにしているのは、一斉配信が1日でほぼ全顧客に当たるため。
  // 混ぜるとどのテンプレートにも等しく解除がぶら下がり、順番も頻度も意味を失う。
  const [scenarioKind, setScenarioKind] = useState<GetOptoutMailAnalysisScenarioKind>("step");
  const mailParams: GetOptoutMailAnalysisParams = { minEvents: 200, scenarioKind };
  const mailQuery = useGetOptoutMailAnalysis(mailParams, {
    query: {
      queryKey: getGetOptoutMailAnalysisQueryKey(mailParams), staleTime: 300000, refetchOnWindowFocus: false,
      refetchInterval: (q) => snapshotIsOld(q.state.data?.coverage.fetchedAt) ? 15_000 : 300_000,
    },
  });
  const refresh = useRefreshLtvOptoutAnalysis({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ["/api/ltv/optout-analysis"] });
        queryClient.invalidateQueries({ queryKey: ["/api/ltv/optout-mail-analysis"] });
      },
    },
  });

  const reset = () => { setCustomerInput(""); setFilters(EMPTY); setPage(1); };
  const data = query.data;

  return (
    <div className="flex flex-col h-full">
      <div className="bg-white px-4 md:px-8 h-14 flex items-center justify-between shrink-0 gap-2" style={{ borderBottom: "1px solid #EBEBEB" }}>
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 md:hidden" />
          <div className="min-w-0">
            <div className="hidden sm:block text-xs" style={{ color: "#9CA3AF" }}>メルマガ配信 · 全経路</div>
            <div className="text-sm md:text-base font-bold leading-tight truncate" style={{ color: "#1A1A1A" }} data-testid="heading-title">メルマガ解除分析</div>
          </div>
        </div>
        <button onClick={() => refresh.mutate(undefined)} disabled={refresh.isPending}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
          style={{ background: YELLOW, color: "#fff", boxShadow: `0 1px 4px ${YELLOW}66` }} data-testid="button-refresh-optouts"
          title="配信履歴と解除データのみ再取得します。購入データは更新しません。">
          <RefreshCw size={12} className={refresh.isPending ? "animate-spin" : ""} />
          <span className="hidden sm:inline">配信・解除データを再取得</span><span className="sm:hidden">再取得</span>
        </button>
      </div>

      <main className="flex-1 overflow-auto p-4 md:p-8" style={{ background: "#F8F8F8" }}>
        <div className="flex flex-col gap-4 md:gap-5">
          {refresh.isError && (
            <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl bg-red-50 px-4 py-3 text-xs text-red-700" style={{ border: "1px solid #FECACA" }} data-testid="alert-refresh-error">
              <AlertTriangle size={14} /> 配信・解除データの再取得に失敗しました。表示中のデータは前回取得分です。
              {refresh.error?.data?.error && <span className="break-all">（{refresh.error.data.error}）</span>}
              <button className="underline" onClick={() => refresh.mutate(undefined)} data-testid="button-retry-refresh">再試行</button>
            </div>
          )}
          {refresh.isSuccess && !refresh.isPending && (
            <div role="status" className="rounded-xl bg-amber-50 px-4 py-2 text-xs text-amber-800" style={{ border: "1px solid #FDE68A" }} data-testid="status-refresh-success">
              {formatDate(refresh.data.fetchedAt)} に配信・解除データを再取得しました（購入データは対象外）。
              {!refresh.data.mailAvailable && " ただし配信履歴は取得できませんでした。"}
            </div>
          )}

          {/* Filters */}
          <section className="bg-white rounded-xl px-4 md:px-5 py-3 md:py-4" style={{ border: "1px solid #EBEBEB" }}
            aria-label="分析の絞り込み条件" data-testid="optout-filters">
            <div className="mb-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-gray-900">顧客別分析</h2>
                <ScopeBadge filtered />
              </div>
              <p className="mt-1 text-xs leading-5 text-gray-500">以下の条件は、解除顧客のKPI・購入から解除までのグラフ・顧客別明細に反映されます。</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(140px,0.6fr)_auto] items-start gap-x-4 gap-y-3">
            <Field label="初回購入月（観測上）">
              <div className="w-full min-w-0" data-testid="picker-purchase-month">
                <EfoDateRangePicker
                  ariaLabel="初回購入月の期間"
                  accentColor="#D97706"
                  value={toOptoutCalendarRange(filters.monthFrom, filters.monthTo, true)}
                  onChange={(range) => {
                    const { from, to } = fromOptoutCalendarRange(range, true);
                    changeFilters({ monthFrom: from, monthTo: to });
                  }}
                />
              </div>
            </Field>
            <Field label="解除推定日">
              <div className="w-full min-w-0" data-testid="picker-optout-date">
                <EfoDateRangePicker
                  ariaLabel="解除推定日の期間"
                  accentColor="#D97706"
                  value={toOptoutCalendarRange(filters.optoutFrom, filters.optoutTo)}
                  onChange={(range) => {
                    const { from, to } = fromOptoutCalendarRange(range);
                    changeFilters({ optoutFrom: from, optoutTo: to });
                  }}
                />
              </div>
            </Field>
            <Field label="顧客番号（部分一致）">
              <input type="text" value={customerInput} onChange={(e) => setCustomerInput(e.target.value)}
                onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
                aria-label="顧客番号（部分一致）"
                placeholder="顧客番号を入力" className={`${inputCls} h-[34px] w-full min-w-0 font-mono`} data-testid="input-customer-code" />
            </Field>
            <div className="md:pt-5">
              <button type="button" onClick={reset} className="h-[34px] whitespace-nowrap text-xs text-amber-700 underline" data-testid="button-reset-filters">条件をクリア</button>
            </div>
            </div>
            <p className="mt-3 text-[11px] leading-5 text-gray-400">
              条件は自動反映されます。初回購入月は選択した日付を含む月を対象にします。
              この条件は顧客別分析に適用され、下部の配信別分析は全体集計です。
            </p>
          </section>

          <SnapshotStatus customerStamp={data?.sources.fetchedAt} deliveryStamp={mailQuery.data?.coverage.fetchedAt} />

          {query.isLoading ? (
            <div className="flex flex-col gap-4" data-testid="optouts-loading">
              <p className="text-xs text-gray-500" role="status">データを準備しています。サーバー起動後の初回は配信履歴の取得に時間がかかります。</p>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full" />)}</div>
              <Skeleton className="h-72 w-full" /><Skeleton className="h-64 w-full" />
            </div>
          ) : query.isError || !data ? (
            <div className="bg-white rounded-xl p-10 text-center text-sm text-red-500" role="alert" style={{ border: "1px solid #EBEBEB" }} data-testid="optouts-error">
              メルマガ解除分析のデータを取得できませんでした。
              {query.error?.data?.error && <div className="mt-1 text-xs break-all">{query.error.data.error}</div>}
              <div className="mt-3"><button className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-700" onClick={() => query.refetch()} data-testid="button-retry-query">再読み込み</button></div>
            </div>
          ) : (
            <Results data={data} fetching={query.isFetching} pageSize={pageSize}
              onPage={setPage} onPageSize={(s) => { setPageSize(s); setPage(1); }} onReset={reset} hasFilters={JSON.stringify(filters) !== JSON.stringify(EMPTY)} />
          )}
          {data && !query.isError && <SourceDiagnostics summary={data.summary} />}
          <MailResults mail={mailQuery.data} mailLoading={mailQuery.isLoading} mailError={mailQuery.isError}
            mailErrorText={mailQuery.error?.data?.error} onRetryMail={() => mailQuery.refetch()}
            scenarioKind={scenarioKind} onScenarioKind={setScenarioKind} />
        </div>
      </main>
    </div>
  );
}

const inputCls = "rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-700 focus-visible:outline-2 focus-visible:outline-amber-500";

function ScopeBadge({ filtered = false }: { filtered?: boolean }) {
  return (
    <span className={`inline-flex shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
      filtered ? "border-amber-200 bg-amber-50 text-amber-800" : "border-gray-200 bg-gray-100 text-gray-600"
    }`}>
      {filtered ? "上部の条件を反映" : "上部の条件は対象外"}
    </span>
  );
}

function SourceDiagnostics({ summary: s }: { summary: LtvOptoutAnalysis["summary"] }) {
  return (
    <section className="mt-2 rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4 md:p-5" data-testid="section-diagnostics">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-bold text-gray-900">参考：データ全体の照合状況</h2>
        <ScopeBadge />
      </div>
      <p className="mt-1 text-xs leading-5 text-gray-500">元データ全体の確認用です。期間・顧客番号を変更しても、ここに表示される件数は変わりません。</p>
      <dl className="mt-3 grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
        <Stat label="購入顧客（全経路）" value={s.purchaseCustomers} testId="diag-purchase" />
        <Stat label="解除顧客" value={s.optoutCustomers} testId="diag-optout" />
        <Stat label="購入データと照合できない解除" value={s.unmatchedOptoutCustomers} testId="diag-unmatched" />
        <Stat label="初回購入月が不明" value={s.unknownPurchaseMonthCustomers} testId="diag-unknown-month" />
        <Stat label="初回購入前の解除のみ" value={s.beforePurchaseOnlyCustomers} testId="diag-before-purchase" />
      </dl>
      <p className="mt-3 text-[11px] leading-5 text-gray-500">件数は顧客単位です。「購入顧客」と「解除顧客」は母集団が異なるため、この2つを割って解除率にはできません。</p>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 text-xs text-gray-500">
      <span>{label}</span>
      <div className="flex min-w-0 items-center gap-1.5">{children}</div>
    </div>
  );
}

function Results({ data, fetching, pageSize, onPage, onPageSize, onReset, hasFilters }: {
  data: LtvOptoutAnalysis; fetching: boolean; pageSize: number; onPage: (p: number) => void; onPageSize: (s: number) => void; onReset: () => void; hasFilters: boolean;
}) {
  const { sources: src, summary: s } = data;
  const empty = s.analyzedCustomers === 0;
  return (
    <div className={`flex flex-col gap-4 md:gap-5 transition-opacity ${fetching ? "opacity-60" : ""}`} aria-busy={fetching}>
      {!src.mailAvailable && (
        <div role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-4 py-3 text-xs leading-5 text-red-700" style={{ border: "1px solid #FECACA" }} data-testid="alert-mail-unavailable">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <div>配信履歴を取得できませんでした。初回購入からの月数の分析は利用できますが、解除前の配信数はすべて「判定不可」です。
            {src.mailError && <span className="block break-all text-red-600/80">詳細: {src.mailError}</span>}</div>
        </div>
      )}

      {/* KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4" data-testid="optout-kpis">
        <Kpi label="分析対象の解除顧客" value={formatNumber(s.analyzedCustomers)} unit="人" accent sub={`条件適用前の照合済み ${formatNumber(s.matchedCustomers)} 人`} testId="kpi-analyzed" />
        <Kpi label="解除前日までに配信記録あり" value={formatNumber(s.observedMailCustomers)} unit="人" sub="取得できた履歴の範囲内" testId="kpi-observed-mail" />
        <Kpi label="解除当日の配信記録あり" value={formatNumber(s.sameDayMailCustomers)} unit="人" sub="解除との前後は不明" testId="kpi-same-day" />
        <Kpi label="累計配信数が判定不可" value={formatNumber(s.cumulativeUnknownCustomers)} unit="人" sub="履歴が部分的なため" testId="kpi-cumulative-unknown" />
      </div>

      {empty ? (
        <div className="bg-white rounded-xl p-10 text-center text-sm text-gray-500" style={CARD} data-testid="optouts-empty">
          条件に一致する解除顧客はいません。
          {hasFilters && <div className="mt-3"><button className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-700" onClick={onReset} data-testid="button-empty-reset">条件をクリア</button></div>}
        </div>
      ) : (
        <>
          <section className="bg-white rounded-xl p-4 md:p-6 min-w-0" style={CARD} data-testid="card-month-distribution">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-gray-900">初回購入から何ヶ月目に解除したか</h2>
              <ScopeBadge filtered />
            </div>
            <p className="mt-0.5 text-xs text-gray-400">解除顧客の人数（初回購入月＝1ヶ月目）。割合は分析対象 {formatNumber(s.analyzedCustomers)} 人に占める比率で、解除率ではありません。</p>
            <div className="mt-3">{data.monthDistribution.length ? <MonthDistributionChart buckets={data.monthDistribution} /> : <NoChart />}</div>
          </section>
          <CustomerTable data={data} pageSize={pageSize} onPage={onPage} onPageSize={onPageSize} />
        </>
      )}

    </div>
  );
}

/** Independently render the delivery analysis even when customer analysis is loading or fails. */
function MailResults({ mail, mailLoading, mailError, mailErrorText, onRetryMail, scenarioKind, onScenarioKind }: {
  mail?: OptoutMailAnalysis; mailLoading: boolean; mailError: boolean; mailErrorText?: string; onRetryMail: () => void;
  scenarioKind: GetOptoutMailAnalysisScenarioKind; onScenarioKind: (kind: GetOptoutMailAnalysisScenarioKind) => void;
}) {
  return (
    <div className="mt-2 flex flex-col gap-4 border-t-2 border-gray-200 pt-5 md:gap-5" data-testid="delivery-analysis-section">
      <div className="border-l-4 border-gray-400 pl-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold text-gray-900">配信別・コホート分析</h2>
          <ScopeBadge />
        </div>
        <p className="mt-1 text-xs leading-5 text-gray-600">
          ここから下の表・グラフは、上部の期間・顧客番号では絞り込まれません。
          配信種別は下のボタン、合算するコホート月は該当グラフの専用条件で選択します。
        </p>
      </div>
      {mailLoading ? (
        <div className="flex flex-col gap-4" data-testid="optout-mail-loading">
          <Skeleton className="h-72 w-full" /><Skeleton className="h-64 w-full" />
        </div>
      ) : mailError || !mail ? (
        <div className="bg-white rounded-xl p-8 text-center text-sm text-red-500" role="alert" style={CARD} data-testid="optout-mail-error">
          配信とオプトアウトの関係を集計できませんでした。顧客別の分析とは個別に再読み込みできます。
          {mailErrorText && <div className="mt-1 text-xs break-all">{mailErrorText}</div>}
          <div className="mt-3"><button className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-700" onClick={onRetryMail} data-testid="button-retry-mail">再読み込み</button></div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2" data-testid="filter-scenario-kind">
            <span className="text-xs font-medium text-gray-600">このエリアの配信種別</span>
            {([
              { value: "step", label: "ステップ配信のみ", hint: "既定。顧客ごとに起動して長期間に分散する配信" },
              { value: "blast", label: "一斉配信のみ", hint: "1〜2日で出し切る配信" },
              { value: "all", label: "すべて", hint: "混ぜると一斉配信がどのテンプレートにも等しくぶら下がります" },
            ] as const).map((option) => (
              <button
                key={option.value}
                title={option.hint}
                onClick={() => onScenarioKind(option.value)}
                data-testid={`button-kind-${option.value}`}
                className={`rounded-lg border px-3 py-1.5 text-xs ${
                  scenarioKind === option.value
                    ? "border-gray-900 bg-gray-900 text-white"
                    : "border-gray-200 bg-white text-gray-700"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <OptoutMailBlocks data={mail} />
        </>
      )}
    </div>
  );
}

function NoChart() { return <div className="h-64 flex items-center justify-center text-sm text-gray-300">表示できる分布がありません</div>; }

function CustomerTable({ data, pageSize, onPage, onPageSize }: { data: LtvOptoutAnalysis; pageSize: number; onPage: (p: number) => void; onPageSize: (s: number) => void }) {
  const { page, totalPages } = data;
  return (
    <section className="bg-white rounded-xl overflow-hidden" style={CARD} data-testid="card-customers">
      <div className="px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-2" style={{ borderBottom: "1px solid #F3F4F6" }}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-bold text-gray-900">顧客別の明細 <span className="ml-1 text-xs font-normal text-gray-400">{formatNumber(data.summary.analyzedCustomers)} 人</span></h2>
          <ScopeBadge filtered />
        </div>
        <label className="flex items-center gap-2 text-xs text-gray-500">表示件数
          <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} className={inputCls} data-testid="select-page-size">
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}件</option>)}
          </select>
        </label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-xs">
          <thead className="bg-gray-50 text-gray-500">
            <tr className="text-left">
              <th className="px-4 py-2 font-medium">顧客番号</th>
              <th className="px-3 py-2 font-medium">初回購入月（観測上）</th>
              <th className="px-3 py-2 font-medium">解除推定日</th>
              <th className="px-3 py-2 font-medium text-right">何ヶ月目</th>
              <th className="px-3 py-2 font-medium text-right">定期件数</th>
              <th className="px-3 py-2 font-medium text-right">前日までの配信記録</th>
              <th className="px-3 py-2 font-medium text-right">同日の配信</th>
              <th className="px-3 py-2 font-medium text-right">累計何通目</th>
              <th className="px-4 py-2 font-medium">配信履歴の状態</th>
            </tr>
          </thead>
          <tbody>
            {data.customers.map((c) => (
              <tr key={c.customerCode} className="border-t border-gray-100" data-testid={`row-customer-${c.customerCode}`}>
                <td className="px-4 py-2 font-mono text-gray-800 whitespace-nowrap">{c.customerCode}</td>
                <td className="px-3 py-2 tabular-nums">{c.firstPurchaseMonth.replace("-", "/")}</td>
                <td className="px-3 py-2 tabular-nums whitespace-nowrap">{dateText(c.optoutDate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{c.monthIndex}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(c.subscriptionCount)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${c.observedBeforeCount == null ? "text-gray-400" : ""}`}>{nn(c.observedBeforeCount)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${c.sameDayCount == null ? "text-gray-400" : ""}`}>{nn(c.sameDayCount)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${c.cumulativeCount == null ? "text-gray-400" : ""}`}>{nn(c.cumulativeCount)}</td>
                <td className="px-4 py-2" title={MAIL_STATUS[c.mailStatus]?.desc}>
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800 whitespace-nowrap">{MAIL_STATUS[c.mailStatus]?.label ?? c.mailStatus}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between gap-2 px-4 md:px-6 py-3 text-xs text-gray-500" style={{ borderTop: "1px solid #F3F4F6" }}>
        <span data-testid="text-page">{formatNumber(page)} / {formatNumber(Math.max(totalPages, 1))} ページ</span>
        <div className="flex gap-1">
          <button disabled={page <= 1} onClick={() => onPage(page - 1)} className="flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-1 disabled:opacity-40" data-testid="button-prev-page"><ChevronLeft size={12} />前へ</button>
          <button disabled={page >= totalPages} onClick={() => onPage(page + 1)} className="flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-1 disabled:opacity-40" data-testid="button-next-page">次へ<ChevronRight size={12} /></button>
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value, testId }: { label: string; value: number; testId: string }) {
  return <div className="rounded-lg bg-gray-50 px-3 py-2" data-testid={testId}><dt className="text-gray-500">{label}</dt><dd className="mt-0.5 text-base font-bold tabular-nums text-gray-900">{formatNumber(value)}<span className="ml-0.5 text-[11px] font-normal text-gray-400">人</span></dd></div>;
}

function Kpi({ label, value, unit, sub, accent, testId }: { label: string; value: string; unit: string; sub?: string; accent?: boolean; testId: string }) {
  return (
    <div className="bg-white rounded-xl p-4 md:p-5" style={CARD} data-testid={testId}>
      <div className="text-xs font-medium text-gray-400">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className="text-xl md:text-2xl font-bold tabular-nums" style={{ color: accent ? YELLOW : "#1A1A1A" }}>{value}</span>
        <span className="text-xs text-gray-400">{unit}</span>
      </div>
      {sub && <div className="mt-0.5 text-[11px] text-gray-400">{sub}</div>}
    </div>
  );
}
