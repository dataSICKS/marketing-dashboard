const STEPS = [
  ["greeting", "挨拶"],
  ["name", "名前入力"],
  ["address", "住所"],
  ["contact", "連絡先"],
  ["product", "商品選択"],
  ["payment", "決済"],
  ["confirm_preview", "確認画面"],
  ["submission", "注文完了ボタン押下"],
] as const;

interface ScenarioCount { scenario: string; count: number }
interface Summary { accessCount: number; cvCount: number }

/** CV is a separate measurement, not another exit bucket to accumulate. */
export function buildEfoFunnel(scenarios: ScenarioCount[], summary: Summary | undefined) {
  if (!summary) return [];
  const counts = new Map<string, number>();
  for (const row of scenarios) {
    counts.set(row.scenario, (counts.get(row.scenario) ?? 0) + row.count);
  }
  const rate = (count: number) => summary.accessCount > 0 ? count / summary.accessCount : 0;
  const steps = STEPS.filter(([key]) => scenarios.length > 0 && (key === "greeting" || counts.has(key)));
  let cumulative = 0;
  const arrivals: { raw: string; name: string; arrival: number; rate: number }[] = [];
  for (const [raw, name] of [...steps].reverse()) {
    cumulative += counts.get(raw) ?? 0;
    arrivals.unshift({ raw, name, arrival: cumulative, rate: rate(cumulative) });
  }
  return [
    ...arrivals,
    { raw: "cv", name: "CV", arrival: summary.cvCount, rate: rate(summary.cvCount) },
  ];
}
