import { useGetLinyScenarioFlow, getGetLinyScenarioFlowQueryKey } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import LinyFlowDiagram from "@/components/LinyFlowDiagram";
import LinyBlockCohorts from "@/components/LinyBlockCohorts";
import LinyStepPerformance from "@/components/LinyStepPerformance";
import LinyRouteSummary from "@/components/LinyRouteSummary";
import { buildLinyFlowUrl, isInvertedDateRange, parseLinyFlowDateParams } from "@/lib/liny-flow-url";
import { useEffect, useMemo, useState } from "react";

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };
const YELLOW = "#FBBF24";
const YELLOW_DARK = "#D97706";
const SWITCH_DATE = "2026-11-24";
const DATE_INPUT_CLS = "rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-800 focus:border-amber-500 focus:outline-none";

type LinyFlowTab = "flow" | "performance";
const VIEW_TABS: { value: LinyFlowTab; label: string }[] = [
  { value: "flow", label: "フロー図" },
  { value: "performance", label: "ステップ別の効果比較" },
];

export default function LinyFlowPage() {
  const [activeTab, setActiveTab] = useState<LinyFlowTab>("flow");
  const [route, setRoute] = useState<"v3" | "oldqr" | "newqr">("v3");
  const [dateFrom, setDateFrom] = useState(() => parseLinyFlowDateParams(window.location.search).dateFrom);
  const [dateTo, setDateTo] = useState(() => parseLinyFlowDateParams(window.location.search).dateTo);

  const rangeError = isInvertedDateRange({ dateFrom, dateTo }) ? "期間の開始日が終了日より後です。" : null;

  useEffect(() => {
    if (rangeError) return;
    const nextUrl = buildLinyFlowUrl(window.location.href, { dateFrom, dateTo });
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [dateFrom, dateTo, rangeError]);

  useEffect(() => {
    const onPopState = () => {
      const next = parseLinyFlowDateParams(window.location.search);
      setDateFrom(next.dateFrom);
      setDateTo(next.dateTo);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const queryParams = useMemo(() => ({
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
  }), [dateFrom, dateTo]);

  const query = useGetLinyScenarioFlow(queryParams, {
    query: {
      queryKey: getGetLinyScenarioFlowQueryKey(queryParams),
      enabled: !rangeError,
      staleTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
      placeholderData: (previous) => previous,
    },
  });

  const isAllPeriod = !dateFrom && !dateTo;
  const isSinceSwitch = dateFrom === SWITCH_DATE && !dateTo;

  const data = query.data;
  const nodes = data?.nodes ?? [];
  const v3Days = data?.v3Days ?? [];
  const oldqrDays = data?.oldqrDays ?? [];
  const newqrDays = data?.newqrDays ?? [];
  const routeSummaries = data?.routeSummaries ?? [];
  const blockCohorts = data?.blockCohorts ?? [];
  const asOf = data?.asOf;
  const summaryOf = (target: string) => routeSummaries.find((s) => s.route === target);
  const v3 = nodes.filter((n) => n.route === "v3");
  const oldqr = nodes.filter((n) => n.route === "oldqr");
  const newqr = nodes.filter((n) => n.route === "newqr");
  const routeIdSets = [v3, oldqr, newqr].map((list) => new Set(list.flatMap((n) => n.identifiers)));
  const idRouteCount = new Map<string, number>();
  for (const set of routeIdSets) {
    for (const id of set) idRouteCount.set(id, (idRouteCount.get(id) ?? 0) + 1);
  }
  const sharedIdentifiers = [...idRouteCount.entries()].filter(([, count]) => count >= 2).map(([id]) => id);
  const activeNodes = route === "v3" ? v3 : route === "oldqr" ? oldqr : newqr;
  const activeDays = route === "v3" ? v3Days : route === "oldqr" ? oldqrDays : newqrDays;
  const routeMeta = {
    v3: {
      label: "V3",
      subtitle: "V3シール経由。Day0・2はQ1の回答別レーン、Day7はQ2、Day20はQ3であらためて分岐します。2026-12-23開始。",
    },
    newqr: {
      label: "新QR/アマギフ",
      subtitle: "アマギフ受取から始まる分岐のない経路。Day1・2・7・20の配信はありません。",
    },
    oldqr: {
      label: "旧QR",
      subtitle: "旧QR経由。配信内容はV3と同じです。2026-12-05より前は「SICKS提案用」の名前で記録されています。",
    },
  } as const;

  return (
    <div className="space-y-5 p-6">
      <header>
        <h1 className="text-xl font-semibold text-gray-900">診断シナリオ フロー</h1>
        <p className="mt-1 text-sm text-gray-500">
          2026-11-24に切り替えた診断シナリオの工程別実績。
          {asOf && (
            <span className="ml-2 text-xs text-gray-400">
              集計時点 {new Date(asOf).toLocaleString("ja-JP")}
            </span>
          )}
        </p>
      </header>

      <div className="rounded-lg bg-white px-4 py-3" style={CARD} data-testid="liny-flow-date-filter">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-gray-600">集計期間</span>
            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-100 p-0.5" role="group" aria-label="集計期間プリセット">
              <button
                type="button"
                aria-pressed={isAllPeriod}
                onClick={() => { setDateFrom(""); setDateTo(""); }}
                data-testid="button-liny-period-all"
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${isAllPeriod ? "bg-amber-100 text-amber-800 shadow-sm" : "text-gray-600 hover:bg-white"}`}
              >
                全期間
              </button>
              <button
                type="button"
                aria-pressed={isSinceSwitch}
                onClick={() => { setDateFrom(SWITCH_DATE); setDateTo(""); }}
                data-testid="button-liny-period-since-switch"
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${isSinceSwitch ? "bg-amber-100 text-amber-800 shadow-sm" : "text-gray-600 hover:bg-white"}`}
              >
                切り替え日（{SWITCH_DATE}）以降
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={dateFrom}
                onChange={(event) => setDateFrom(event.target.value)}
                className={DATE_INPUT_CLS}
                aria-label="集計期間の開始日"
                data-testid="input-liny-date-from"
              />
              <span className="text-xs text-gray-400">〜</span>
              <input
                type="date"
                value={dateTo}
                onChange={(event) => setDateTo(event.target.value)}
                className={DATE_INPUT_CLS}
                aria-label="集計期間の終了日"
                data-testid="input-liny-date-to"
              />
            </div>
            {!isAllPeriod && (
              <button
                type="button"
                onClick={() => { setDateFrom(""); setDateTo(""); }}
                data-testid="button-liny-period-clear"
                className="text-xs text-amber-700 underline hover:text-amber-800"
              >
                クリア
              </button>
            )}
          </div>
          {query.isFetching && (
            <span className="text-xs text-amber-700" role="status">集計中...</span>
          )}
        </div>
        {rangeError && (
          <p className="mt-2 text-xs text-red-600" role="alert">{rangeError}</p>
        )}
      </div>

      {rangeError && !data ? (
        <div className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800" style={CARD}>
          上の期間フィルターで開始日・終了日を修正するか、「全期間」または「クリア」を押してください。
        </div>
      ) : query.isLoading && !data ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      ) : query.isError || !data ? (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" style={CARD}>
          データを取得できませんでした。
          {query.error instanceof Error ? ` ${query.error.message}` : ""}
        </div>
      ) : (
        <>
      <div className="overflow-x-auto" style={{ borderBottom: "1px solid #EBEBEB" }}>
        <div className="flex min-w-max items-center gap-0" role="tablist" aria-label="診断シナリオの表示切替">
          {VIEW_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.value}
              onClick={() => setActiveTab(tab.value)}
              className="relative whitespace-nowrap px-4 py-2.5 text-sm font-medium transition-all"
              style={{ color: activeTab === tab.value ? YELLOW_DARK : "#9CA3AF" }}
              data-testid={`tab-liny-${tab.value}`}
            >
              {tab.label}
              {activeTab === tab.value && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full" style={{ background: YELLOW }} />
              )}
            </button>
          ))}
        </div>
      </div>

      <LinyRouteSummary
        rows={routeSummaries}
        labels={{ v3: routeMeta.v3.label, newqr: routeMeta.newqr.label, oldqr: routeMeta.oldqr.label }}
        active={route}
        onSelect={(value) => setRoute(value as typeof route)}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-gray-200 bg-gray-100 p-1" role="group" aria-label="表示する経路">
          {(["v3", "newqr", "oldqr"] as const).map(value => (
            <button key={value} type="button" aria-pressed={route === value} onClick={() => setRoute(value)}
              className={`rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-amber-600 ${route === value ? "bg-amber-100 text-amber-700 shadow-sm" : "text-gray-500 hover:bg-white"}`}>
              {routeMeta[value].label}
            </button>
          ))}
        </div>
        {activeTab === "flow" && (
          <span className="text-xs text-gray-500">工程を選択すると詳しい実績を表示します</span>
        )}
      </div>

      {activeTab === "performance" ? (
        <LinyStepPerformance
          nodes={activeNodes}
          sharedIdentifiers={sharedIdentifiers}
        />
      ) : (
        <>
          <div>
            <LinyFlowDiagram
              key={route}
              nodes={activeNodes}
              days={activeDays}
              title={routeMeta[route].label}
              subtitle={routeMeta[route].subtitle}
              summary={summaryOf(route)}
              sharedIdentifiers={sharedIdentifiers}
            />
          </div>

          <LinyBlockCohorts rows={blockCohorts} />
        </>
      )}
        </>
      )}
    </div>
  );
}
