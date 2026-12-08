import { useGetLinyDiagnosisSummary, getGetLinyDiagnosisSummaryQueryKey } from "@workspace/api-client-react";
import { AlertTriangle, RefreshCw, Users, Info } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatNumber } from "@/lib/format";

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };
const YELLOW = "#FBBF24";

const pct = (value: number | null | undefined, digits = 1) =>
  value === null || value === undefined ? "—" : `${(value * 100).toFixed(digits)}%`;
const diffPt = (value: number | null | undefined) => {
  if (value === null || value === undefined) return "—";
  const pt = value * 100;
  const sign = pt > 0 ? "+" : "";
  return `${sign}${pt.toFixed(1)}pt`;
};

export default function LineDiagnosisSummary() {
  const query = useGetLinyDiagnosisSummary({
    query: {
      queryKey: getGetLinyDiagnosisSummaryQueryKey(),
      staleTime: 300000,
      refetchOnWindowFocus: false,
    },
  });
  const data = query.data;
  const total = data?.totalFriends ?? 0;
  const answered = data?.answeredFriends ?? 0;
  const unanswered = data?.unansweredFriends ?? 0;
  const answeredWidth = total > 0 ? `${(answered / total) * 100}%` : "0%";
  const unansweredWidth = total > 0 ? `${(unanswered / total) * 100}%` : "0%";
  const fetchedAt = data ? new Date(data.asOf).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }) : "";
  const startedLabel = data?.scenarioStartedAt ? new Date(data.scenarioStartedAt).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }) : "";

  return (
    <section className="flex flex-col gap-4 md:gap-5" data-testid="line-diagnosis-summary">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.12em] text-amber-700">DIAGNOSIS / SINCE SCENARIO START</p>
          <h2 className="mt-1 text-lg font-bold text-gray-900">診断回答の有無 × CV</h2>
          <p className="mt-1 text-xs leading-5 text-gray-500">診断シナリオ開始以降に追加された友だちを診断回答の有無で分け、ECforce受注ベースCVとCVRを比較します。</p>
        </div>
        <button
          type="button"
          onClick={() => query.refetch()}
          disabled={query.isFetching}
          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 transition-colors hover:border-amber-300 hover:bg-amber-50 disabled:cursor-wait disabled:opacity-60"
          data-testid="button-line-diagnosis-refresh"
        >
          <RefreshCw size={13} className={query.isFetching ? "animate-spin" : ""} />
          {query.isFetching ? "取得中" : "最新データを取得"}
        </button>
      </div>

      {query.isLoading ? (
        <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]" data-testid="line-diagnosis-loading">
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : query.isError || !data ? (
        <div className="rounded-xl bg-white p-8 text-center" style={CARD} role="alert" data-testid="line-diagnosis-error">
          <AlertTriangle size={18} className="mx-auto text-amber-600" />
          <p className="mt-2 text-sm font-semibold text-gray-800">診断回答状況を取得できませんでした。</p>
          <p className="mt-1 text-xs text-gray-500">通信状態を確認して、もう一度お試しください。</p>
          <button type="button" onClick={() => query.refetch()} className="mt-4 rounded-lg px-3 py-2 text-xs font-semibold text-white" style={{ background: YELLOW }} data-testid="button-line-diagnosis-retry">
            再読み込み
          </button>
        </div>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
            <section className="min-w-0 rounded-xl bg-white p-4 md:p-5" style={CARD} data-testid="card-line-diagnosis-population">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-gray-900">診断回答の有無</h3>
                  <p className="mt-1 text-[11px] leading-5 text-gray-500">
                    {startedLabel ? `${startedLabel}（シナリオ開始）以降に追加された友だち` : "診断シナリオ開始以降に追加された友だち"}
                  </p>
                </div>
                <div className="rounded-lg bg-amber-50 p-2 text-amber-700"><Users size={17} /></div>
              </div>
              {total === 0 ? (
                <div className="mt-5 rounded-lg border border-dashed border-gray-200 bg-gray-50 px-4 py-6 text-center" data-testid="line-diagnosis-no-friends">
                  <p className="text-sm font-semibold text-gray-700">対象の友だちはまだありません</p>
                  <p className="mt-1 text-xs text-gray-500">診断シナリオ開始以降の友だちデータが取り込まれると、診断回答の有無を表示します。</p>
                </div>
              ) : (
                <>
                  <div className="mt-5 flex items-end gap-2">
                    <span className="text-3xl font-bold tracking-tight text-gray-900 tabular-nums">{formatNumber(total)}</span>
                    <span className="pb-1 text-xs text-gray-500">友だち</span>
                  </div>
                  <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-gray-100" aria-label="診断回答の有無の人数比">
                    <div className="transition-[width] duration-300" style={{ width: answeredWidth, background: YELLOW }} />
                    <div className="transition-[width] duration-300" style={{ width: unansweredWidth, background: "#CBD5E1" }} />
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-amber-50/70 p-3">
                      <div className="flex items-center gap-2 text-[11px] font-medium text-gray-600"><span className="h-2 w-2 rounded-full" style={{ background: YELLOW }} />診断回答あり</div>
                      <div className="mt-1.5 text-xl font-bold tabular-nums text-gray-900">{formatNumber(answered)}<span className="ml-1 text-xs font-normal text-gray-500">人</span></div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <div className="flex items-center gap-2 text-[11px] font-medium text-gray-600"><span className="h-2 w-2 rounded-full bg-slate-400" />診断回答なし</div>
                      <div className="mt-1.5 text-xl font-bold tabular-nums text-gray-900">{formatNumber(unanswered)}<span className="ml-1 text-xs font-normal text-gray-500">人</span></div>
                    </div>
                  </div>
                </>
              )}
              {data.unmatchedAnswerFriends > 0 && (
                <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900" data-testid="line-diagnosis-unmatched">
                  友だちマスターに存在しない診断回答ID：<strong className="tabular-nums">{formatNumber(data.unmatchedAnswerFriends)}人</strong>（上記の友だち比較には含みません）
                </p>
              )}
            </section>

            <section className="min-w-0 rounded-xl bg-white p-4 md:p-5" style={CARD} data-testid="card-line-diagnosis-subscription">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-gray-900">CVとの比較</h3>
                  <p className="mt-1 text-[11px] leading-5 text-gray-500">診断シナリオと同じ定義（ECforce受注ベースCV）</p>
                </div>
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-800">受注ベース</span>
              </div>
              <div className="mt-4 overflow-x-auto rounded-lg border border-gray-100">
                <table className="w-full min-w-[360px] text-xs" data-testid="table-line-diagnosis-comparison">
                  <thead className="bg-gray-50 text-gray-500">
                    <tr className="text-left">
                      <th className="px-3 py-2.5 font-medium">グループ</th>
                      <th className="px-3 py-2.5 text-right font-medium">対象人数</th>
                      <th className="px-3 py-2.5 text-right font-medium">CV</th>
                      <th className="px-3 py-2.5 text-right font-medium">CVR</th>
                    </tr>
                  </thead>
                  <tbody className="text-gray-700">
                    <ComparisonRow label="診断回答あり" count={total > 0 ? answered : null} cv={data.answeredCv} cvr={data.answeredCvr} />
                    <ComparisonRow label="診断回答なし" count={total > 0 ? unanswered : null} cv={data.unansweredCv} cvr={data.unansweredCvr} />
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-[11px] leading-5 text-gray-500">
                CVR差分（回答あり − 回答なし）：
                <strong className={`ml-1 font-semibold tabular-nums ${data.cvrDiff !== null && data.cvrDiff > 0 ? "text-emerald-700" : data.cvrDiff !== null && data.cvrDiff < 0 ? "text-rose-700" : "text-gray-700"}`}>
                  {diffPt(data.cvrDiff)}
                </strong>
              </p>
              <p className="mt-2 text-[11px] leading-5 text-gray-500">CVR ＝ 各グループのCV ÷ 対象人数。診断シナリオ開始日以降のECforce LP受注ベースCVを集計しています。</p>
            </section>
          </div>

          <section className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 md:px-5" data-testid="line-diagnosis-scope">
            <h3 className="flex items-center gap-1.5 text-xs font-bold text-amber-950"><Info size={13} />この比較の範囲</h3>
            <p className="mt-1.5 text-[11px] leading-5 text-amber-950/80">
              診断シナリオ（SICKS提案用／アマギフ経由）を開始したタイミング{startedLabel ? `（${startedLabel}）` : ""}以降に追加されたLINE友だちを対象に、診断回答の有無をユニークIDで集計しています（ブロック済みを含む）。
              CVは診断シナリオ画面と同じECforce LPデータ（受注ベース・開始日以降）を使い、診断シナリオURLのCVを「診断回答あり」、その他のLINE配信・リッチメニューURLのCVを「診断回答なし」として集計しています。
            </p>
            <p className="mt-1 text-[11px] text-amber-950/70">データ取得日時：<span className="tabular-nums">{fetchedAt}</span>（日本時間／取得時刻であり、元データの同期時刻ではありません）</p>
          </section>
        </>
      )}
    </section>
  );
}

function ComparisonRow({ label, count, cv, cvr }: { label: string; count: number | null; cv: number; cvr: number | null }) {
  return (
    <tr className="border-t border-gray-100">
      <th scope="row" className="px-3 py-3 text-left font-medium">{label}</th>
      <td className="px-3 py-3 text-right tabular-nums">{count === null ? "—" : `${formatNumber(count)}人`}</td>
      <td className="px-3 py-3 text-right tabular-nums font-semibold text-gray-900">{formatNumber(cv)}件</td>
      <td className="px-3 py-3 text-right tabular-nums font-semibold text-amber-800">{pct(cvr)}</td>
    </tr>
  );
}
