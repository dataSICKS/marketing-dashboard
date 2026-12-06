import type { LinyScenarioFlowNode } from "@workspace/api-client-react";

export type StepPerformanceRow = LinyScenarioFlowNode & {
  chartLabel: string;
  chartClicks: number | null;
  chartCv: number | null;
  cvrValue: number | null;
  shared: boolean;
};

/** Keep independent branch results separate; never sum estimated reach or unique people. */
export function buildStepPerformanceRows(
  nodes: readonly LinyScenarioFlowNode[],
  sharedIdentifiers: readonly string[],
): StepPerformanceRow[] {
  const shared = new Set(sharedIdentifiers);
  const sorted = [...nodes].sort((a, b) => a.day - b.day || a.column - b.column || a.id.localeCompare(b.id));
  const seen = new Map<string, number>();
  return sorted.map((node) => {
    const base = node.choice
      ? `Day${node.day}-${String.fromCharCode(65 + Math.max(0, node.column))}`
      : `Day${node.day}`;
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    return {
      ...node,
      chartLabel: occurrence > 1 ? `${base}-${occurrence}` : base,
      chartClicks: node.measured ? node.clicks : null,
      chartCv: node.measured ? node.cv : null,
      cvrValue: node.measured && node.clicks > 0 ? node.cv / node.clicks : null,
      shared: node.identifiers.some((identifier) => shared.has(identifier)),
    };
  });
}
