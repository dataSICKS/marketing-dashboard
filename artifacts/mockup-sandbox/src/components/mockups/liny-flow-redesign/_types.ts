export type LinyScenarioFlowNodeRoute =
  (typeof LinyScenarioFlowNodeRoute)[keyof typeof LinyScenarioFlowNodeRoute];

export const LinyScenarioFlowNodeRoute = {
  normal: "normal",
  amagift: "amagift",
} as const;

export type LinyScenarioFlowNodeBranch =
  (typeof LinyScenarioFlowNodeBranch)[keyof typeof LinyScenarioFlowNodeBranch];

export const LinyScenarioFlowNodeBranch = {
  all: "all",
  q1: "q1",
  q2: "q2",
  q3: "q3",
} as const;

export interface LinyScenarioFlowNode {
  id: string;
  day: number;
  route: LinyScenarioFlowNodeRoute;
  branch: LinyScenarioFlowNodeBranch;
  choice?: string | null;
  label: string;
  column: number;
  /** Estimated: friends whose scenario started at least day days ago */
  reached: number;
  /** Friends not yet at this day; the number will still grow */
  pending: number;
  clicks: number;
  clickFriends: number;
  cv: number;
  clickRate?: number | null;
  cvr?: number | null;
  cvrOnReach?: number | null;
  identifiers: string[];
  /** False means not measured, not zero */
  measured: boolean;
}

export interface LinyScenarioCount {
  name: string;
  event: string;
  count: number;
}

export type LinyScenarioFlowResponseRouteSummariesItemRoute =
  (typeof LinyScenarioFlowResponseRouteSummariesItemRoute)[keyof typeof LinyScenarioFlowResponseRouteSummariesItemRoute];

export const LinyScenarioFlowResponseRouteSummariesItemRoute = {
  normal: "normal",
  amagift: "amagift",
} as const;

export type LinyScenarioFlowResponseRouteSummariesItem = {
  route: LinyScenarioFlowResponseRouteSummariesItemRoute;
  /** Friends who started the scenario */
  started: number;
  /** Of those */
  branched: number;
  branchRate?: number | null;
};

export type LinyScenarioFlowResponseRichMenuItem = {
  day: number;
  identifier: string;
};

export interface LinyScenarioFlowResponse {
  nodes: LinyScenarioFlowNode[];
  normalDays: number[];
  amagiftDays: number[];
  routeSummaries: LinyScenarioFlowResponseRouteSummariesItem[];
  scenarioCounts: LinyScenarioCount[];
  /** Rich-menu URLs; not a scenario delivery, shown separately */
  richMenu: LinyScenarioFlowResponseRichMenuItem[];
  /** Diagnostic URLs that could not be matched to a step */
  unmatchedIdentifiers: string[];
  notes: string[];
  asOf: string;
}

