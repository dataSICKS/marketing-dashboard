import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetLtvOptoutAnalysis, useRefreshLtvOptoutAnalysis, getGetLtvOptoutAnalysisQueryKey,
  useGetOptoutMailAnalysis, getGetOptoutMailAnalysisQueryKey, getGetSameDayStepDeliveriesQueryKey,
} from "@workspace/api-client-react";
import type {
  GetLtvOptoutAnalysisParams, GetOptoutMailAnalysisParams, GetOptoutMailAnalysisScenarioKind,
  LtvOptoutAnalysis, OptoutMailAnalysis,
} from "@workspace/api-client-react";
import { RefreshCw, AlertTriangle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { MonthDistributionChart } from "@/components/LtvOptoutCharts";
import { OptoutMailBlocks } from "@/components/OptoutMailBlocks";
import { LtvPurchaseCohorts } from "@/components/LtvPurchaseCohorts";
import { formatNumber, formatDate } from "@/lib/format";
import { recentDateRange } from "@/lib/default-date-range";
import EfoDateRangePicker from "@/components/EfoDateRangePicker";
import { toOptoutCalendarRange, fromOptoutCalendarRange } from "@/lib/ltv-optout-date-range";
import { SameDayStepDeliveries } from "@/components/SameDayStepDeliveries";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const YELLOW = "#FBBF24";
const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };
const ANALYSIS_TABS = [
  { value: "timing", label: "購入・解除タイミング" },
  { value: "same-day", label: "同日複数配信" },
  { value: "delivery", label: "配信別・コホート分析" },
] as const;
type AnalysisTab = typeof ANALYSIS_TABS[number]["value"];
function initialTab(): AnalysisTab {
  const value = new URLSearchParams(window.location.search).get("tab");
  return ANALYSIS_TABS.find((tab) => tab.value === value)?.value ?? "timing";
}

interface Draft { monthFrom: string; monthTo: string; optoutFrom: string; optoutTo: string }
const EMPTY: Draft = { monthFrom: "", monthTo: "", optoutFrom: "", optoutTo: "" };
function defaultFilters(): Draft {
  const { from, to } = recentDateRange(new Date(), "-");
  return { ...EMPTY, optoutFrom: from, optoutTo: to };
}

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
  const [activeTab, setActiveTab] = useState<AnalysisTab>(initialTab);
  // Mount on first visit, then keep panels mounted to preserve each analysis's local filters.
  const [visitedTabs, setVisitedTabs] = useState<Set<AnalysisTab>>(() => new Set([activeTab]));
  const changeTab = (value: string) => {
    const tab = ANALYSIS_TABS.find((item) => item.value === value)?.value;
    if (!tab) return;
    setActiveTab(tab);
    setVisitedTabs((current) => new Set([...current, tab]));
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    window.history.replaceState(window.history.state, "", url);
  };
  const [filters, setFilters] = useState<Draft>(defaultFilters);

  const changeFilters = (patch: Partial<Draft>) => setFilters((current) => ({ ...current, ...patch }));

  const params: GetLtvOptoutAnalysisParams = {
    ...(filters.monthFrom && { monthFrom: filters.monthFrom }),
    ...(filters.monthTo && { monthTo: filters.monthTo }),
    ...(filters.optoutFrom && { optoutFrom: filters.optoutFrom }),
    ...(filters.optoutTo && { optoutTo: filters.optoutTo }),
    // 明細は表示しないので顧客行は最小限にする。集計値はページングの影響を受けない。
    page: 1, pageSize: 1,
  };
  const query = useGetLtvOptoutAnalysis(params, {
    query: {
      queryKey: getGetLtvOptoutAnalysisQueryKey(params), staleTime: 300000, refetchOnWindowFocus: false,
      enabled: activeTab === "timing",
      refetchInterval: (q) => snapshotIsOld(q.state.data?.sources?.fetchedAt) ? 15_000 : 300_000,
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
      enabled: activeTab === "delivery",
      refetchInterval: (q) => snapshotIsOld(q.state.data?.coverage?.fetchedAt) ? 15_000 : 300_000,
    },
  });
  const refresh = useRefreshLtvOptoutAnalysis({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ["/api/ltv/optout-analysis"] });
        queryClient.invalidateQueries({ queryKey: ["/api/ltv/optout-mail-analysis"] });
        queryClient.invalidateQueries({ queryKey: getGetSameDayStepDeliveriesQueryKey() });
      },
    },
  });

  const reset = () => setFilters(EMPTY);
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

          <Tabs value={activeTab} onValueChange={changeTab} className="flex flex-col gap-4 md:gap-5">
            <div className="sticky top-0 z-20 overflow-x-auto bg-[#F8F8F8]" style={{ borderBottom: "1px solid #EBEBEB" }}>
              <TabsList aria-label="メルマガ解除分析の切り替え" className="flex h-auto min-w-max items-center justify-start gap-0 rounded-none bg-transparent p-0">
                {ANALYSIS_TABS.map((tab) => (
                  <TabsTrigger key={tab.value} value={tab.value}
                    data-testid={`tab-optouts-${tab.value}`}
                    className="relative whitespace-nowrap rounded-none px-4 py-2.5 text-sm font-medium transition-all data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                    style={{ color: activeTab === tab.value ? "#D97706" : "#9CA3AF" }}>
                    {tab.label}
                    {activeTab === tab.value && (
                      <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full" style={{ background: YELLOW }} />
                    )}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          {visitedTabs.has("timing") && (
          <TabsContent value="timing" forceMount className="mt-0 space-y-4 data-[state=inactive]:hidden md:space-y-5">
          {/* These filters belong only to purchase/opt-out timing. */}
          <section className="bg-white rounded-xl px-4 md:px-5 py-3 md:py-4" style={{ border: "1px solid #EBEBEB" }}
            aria-label="分析の絞り込み条件" data-testid="optout-filters">
            <div className="mb-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-gray-900">購入顧客・初回購入月コホート分析</h2>
                <ScopeBadge filtered />
              </div>
              <p className="mt-1 text-xs leading-5 text-gray-500">以下の条件は、このタブの解除顧客のKPI・購入から解除までのグラフ・初回購入月コホートに自動反映されます。他のタブには反映されません。</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3">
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
            <div className="md:pt-5">
              <button type="button" onClick={reset} className="h-[34px] whitespace-nowrap text-xs text-amber-700 underline" data-testid="button-reset-filters">条件をクリア</button>
            </div>
            </div>
          </section>

          <SnapshotStatus customerStamp={data?.sources?.fetchedAt} />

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
            <Results data={data} fetching={query.isFetching} onReset={reset}
              hasFilters={JSON.stringify(filters) !== JSON.stringify(EMPTY)} />
          )}
          {data && !query.isError && <SourceDiagnostics summary={data.summary} />}
          </TabsContent>
          )}
          {visitedTabs.has("same-day") && (
            <TabsContent value="same-day" forceMount className="mt-0 data-[state=inactive]:hidden">
              <SameDayStepDeliveries active={activeTab === "same-day"} />
            </TabsContent>
          )}
          {visitedTabs.has("delivery") && (
          <TabsContent value="delivery" forceMount className="mt-0 space-y-4 data-[state=inactive]:hidden md:space-y-5">
          <SnapshotStatus deliveryStamp={mailQuery.data?.coverage?.fetchedAt} />
          <MailResults mail={mailQuery.data} mailLoading={mailQuery.isLoading} mailError={mailQuery.isError}
            mailErrorText={mailQuery.error?.data?.error} onRetryMail={() => mailQuery.refetch()}
            scenarioKind={scenarioKind} onScenarioKind={setScenarioKind} />
          </TabsContent>
          )}
          </Tabs>
        </div>
      </main>
    </div>
  );
}

function ScopeBadge({ filtered = false }: { filtered?: boolean }) {
  return (
    <span className={`inline-flex shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
      filtered ? "border-amber-200 bg-amber-50 text-amber-800" : "border-gray-200 bg-gray-100 text-gray-600"
    }`}>
      {filtered ? "このタブの条件を反映" : "上部の条件は対象外"}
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
      <p className="mt-1 text-xs leading-5 text-gray-500">元データ全体の確認用です。上部の期間を変更しても、ここに表示される件数は変わりません。</p>
      <dl className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <Stat label="購入顧客（全経路）" value={s.purchaseCustomers} testId="diag-purchase" />
        <Stat label="解除顧客" value={s.optoutCustomers} testId="diag-optout" />
        <Stat label="初回購入月が不明" value={s.unknownPurchaseMonthCustomers} testId="diag-unknown-month" />
        <Stat label="初回購入前の解除のみ" value={s.beforePurchaseOnlyCustomers} testId="diag-before-purchase" />
      </dl>
      <p className="mt-3 text-[11px] leading-5 text-gray-500">
        件数は顧客単位です。「購入顧客」と「解除顧客」は母集団が違うので、この2つを割っても解除率にはなりません。
        解除率は上部の<strong>「配信対象のオプトアウト率」</strong>（分母＝配信履歴にいる顧客）を見てください。
      </p>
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

function Results({ data, fetching, onReset, hasFilters }: {
  data: LtvOptoutAnalysis; fetching: boolean; onReset: () => void; hasFilters: boolean;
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
        <Kpi label="配信対象のオプトアウト率"
          value={s.deliveryTargetOptoutRate === null || s.deliveryTargetOptoutRate === undefined
            ? "—" : `${(s.deliveryTargetOptoutRate * 100).toFixed(2)}%`}
          unit=""
          sub={`${formatNumber(s.deliveryTargetOptouts)} / ${formatNumber(s.deliveryTargetCustomers)} 人・全体集計`}
          testId="kpi-delivery-optout-rate" />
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
            <p className="mt-0.5 text-xs text-gray-400">解除顧客 {formatNumber(s.analyzedCustomers)} 人の内訳／初回購入月＝1ヶ月目</p>
            <div className="mt-3">{data.monthDistribution.length ? <MonthDistributionChart buckets={data.monthDistribution} /> : <NoChart />}</div>
          </section>
          <LtvPurchaseCohorts rows={data.purchaseMonthCohorts} />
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
    <div className="flex flex-col gap-4 md:gap-5" data-testid="delivery-analysis-section">
      <div className="border-l-4 border-gray-400 pl-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold text-gray-900">配信別・コホート分析</h2>
          <span className="rounded-md border border-gray-200 bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">専用の配信条件で集計</span>
        </div>
        <p className="mt-1 text-xs leading-5 text-gray-600">
          このタブ内の配信種別と、各グラフのコホート月で集計します。
          他のタブの期間指定は反映されません。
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
