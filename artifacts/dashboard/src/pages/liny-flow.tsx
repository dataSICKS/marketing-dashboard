import { useGetLinyScenarioFlow, getGetLinyScenarioFlowQueryKey } from "@workspace/api-client-react";
import { AlertTriangle, Info } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import LinyFlowDiagram from "@/components/LinyFlowDiagram";
import LinyBlockCohorts from "@/components/LinyBlockCohorts";
import { formatNumber } from "@/lib/format";

const CARD = { border: "1px solid #EBEBEB", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };

const EVENT_LABELS: Record<string, string> = {
  registered: "登録", started: "開始", stopped: "停止", completed: "読了",
};

export default function LinyFlowPage() {
  const query = useGetLinyScenarioFlow({
    query: { queryKey: getGetLinyScenarioFlowQueryKey(), staleTime: 5 * 60 * 1000 },
  });

  if (query.isLoading) {
    return (
      <div className="space-y-3 p-6">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  if (query.isError || !query.data) {
    return (
      <div className="p-6">
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" style={CARD}>
          データを取得できませんでした。
          {query.error instanceof Error ? ` ${query.error.message}` : ""}
        </div>
      </div>
    );
  }

  const { nodes, normalDays, amagiftDays, routeSummaries, blockCohorts, scenarioCounts, richMenu, unmatchedIdentifiers, notes, asOf } = query.data;
  const summaryOf = (route: string) => routeSummaries.find((s) => s.route === route);
  const normal = nodes.filter((n) => n.route === "normal");
  const amagift = nodes.filter((n) => n.route === "amagift");
  const measured = nodes.filter((n) => n.measured).length;
  const sicks = scenarioCounts.filter((s) => s.name.startsWith("SICKS提案用"));

  return (
    <div className="space-y-5 p-6">
      <header>
        <h1 className="text-xl font-semibold text-gray-900">診断シナリオ フロー</h1>
        <p className="mt-1 text-sm text-gray-500">
          2026-11-24に切り替えた診断シナリオの工程別実績。
          <span className="ml-2 text-xs text-gray-400">
            集計時点 {new Date(asOf).toLocaleString("ja-JP")}
          </span>
        </p>
      </header>

      {measured === 0 && (
        <div className="flex gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800" style={CARD}>
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">クリック数とCV数がまだ1工程も測れていません。</p>
            <p className="mt-1 text-xs leading-relaxed">
              各工程のLPリンクをLINYの「計測URL」として登録すると、その日からアクセスが記録されます。
              登録後、URLの <code className="rounded bg-amber-100 px-1">?u=</code> の値（ECforceの識別子）を
              工程に割り当てれば、この画面のクリック・CV・CVRが埋まります。
              <strong>いま「—」になっているのは0件という意味ではありません。</strong>
            </p>
          </div>
        </div>
      )}

      <div className="rounded-lg bg-white px-4 py-3" style={CARD}>
        <h2 className="mb-2 text-xs font-semibold text-gray-700">シナリオの状況</h2>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {sicks.length === 0 && <p className="text-xs text-gray-400">まだ記録がありません。</p>}
          {sicks.map((s) => (
            <div key={`${s.name}-${s.event}`} className="text-xs">
              <span className="text-gray-500">{s.name}</span>
              <span className="mx-1 text-gray-300">/</span>
              <span className="text-gray-500">{EVENT_LABELS[s.event] ?? s.event}</span>
              <span className="ml-1.5 tabular-nums font-medium text-gray-900">{formatNumber(s.count)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-8 xl:flex-row">
        <LinyFlowDiagram
          nodes={normal}
          days={normalDays}
          title="通常経路"
          subtitle="友だち追加 → 診断 → 結果で4分岐。Day2・7・20に診断回答による分岐がある"
          summary={summaryOf("normal")}
        />
        <LinyFlowDiagram
          nodes={amagift}
          days={amagiftDays}
          title="アマギフQR経由"
          subtitle="アマギフ受取から入る。診断の分岐は無く、Day2・7・20は配信しない。全員向けの工程は通常経路とURLが共通"
          summary={summaryOf("amagift")}
        />
      </div>

      <LinyBlockCohorts rows={blockCohorts} />

      {richMenu.length > 0 && (
        <div className="rounded-lg bg-white px-4 py-3" style={CARD}>
          <h2 className="mb-1 text-xs font-semibold text-gray-700">リッチメニューのURL</h2>
          <p className="mb-2 text-[11px] text-gray-500">
            工程の配信ではなく、その期間に表示しているリッチメニューのリンクです。フロー図の数字には含めていません。
          </p>
          <div className="flex flex-wrap gap-2">
            {richMenu.map((item) => (
              <span key={item.identifier} className="rounded bg-gray-100 px-2 py-1 text-[11px] text-gray-600">
                Day{item.day}
                <span className="ml-1.5 font-mono text-[10px] text-gray-500">{item.identifier}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {unmatchedIdentifiers.length > 0 && (
        <div className="rounded-lg bg-amber-50 px-4 py-3" style={CARD}>
          <h2 className="mb-1 text-xs font-semibold text-amber-800">工程に割り当てられなかった配信URL</h2>
          <p className="mb-2 text-[11px] text-amber-700">
            配信URL名が想定の形（<code>20d_q3_毛先広がり_shindan</code>）に合わないか、選択肢の名前が対応表にありません。
            捨てずにここに出しています。
          </p>
          <div className="flex flex-wrap gap-1.5">
            {unmatchedIdentifiers.map((id) => (
              <span key={id} className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] text-amber-800">{id}</span>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-lg bg-white px-4 py-3" style={CARD}>
        <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-gray-700">
          <Info className="h-3.5 w-3.5" />
          数字の読み方
        </h2>
        <ul className="space-y-1.5">
          {notes.map((note) => (
            <li key={note} className="text-xs leading-relaxed text-gray-600">
              ・{note.replaceAll("**", "")}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
