/**
 * そのブロックに画面上部の絞り込みが効くかどうかを示すバッジ。
 *
 * 同じ画面の中に「上部の条件で絞られるブロック」と「全体集計のブロック」が混在すると、
 * 数字が動かない理由が分からなくなる。文章で書くより1個の印で示す。
 */
export function ScopeBadge({ filtered = false }: { filtered?: boolean }) {
  return (
    <span className={`inline-flex shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
      filtered ? "border-amber-200 bg-amber-50 text-amber-800" : "border-gray-200 bg-gray-100 text-gray-600"
    }`}>
      {filtered ? "上部の条件を反映" : "上部の条件は対象外"}
    </span>
  );
}

export default ScopeBadge;
