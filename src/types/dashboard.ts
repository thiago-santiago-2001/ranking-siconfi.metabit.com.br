export type DimensionStatus = "fulfilled" | "partial" | "zero";

export type Dimension = {
  code: string;
  title: string;
  group: string;
};

export type DimensionValue = {
  code: string;
  title: string;
  group: string;
  value: number;
  status: DimensionStatus;
};

export type Municipality = {
  id: string;
  position: number;
  name: string;
  uf: string;
  score: number;
  fulfilledCount: number;
  partialCount: number;
  zeroCount: number;
  completionRate: number;
  dimensions: Record<string, number>;
};

export type ScoreBand = {
  label: string;
  color: string;
  count: number;
};

export type StateStat = {
  uf: string;
  count: number;
  averageScore: number;
  averageCompletion: number;
  bestScore: number;
};

export type DimensionStat = Dimension & {
  averageValue: number;
  fulfilledCount: number;
  partialCount: number;
  zeroCount: number;
};

export type DashboardStats = {
  totalMunicipalities: number;
  nationalAverage: number;
  bestScore: number;
  worstScore: number;
  maxScore: number;
  averageCompletion: number;
  scoreBands: ScoreBand[];
};

export type DashboardPayload = {
  generatedAt: string;
  dimensions: Dimension[];
  municipalities: Municipality[];
  stats: DashboardStats;
  stateStats: StateStat[];
  dimensionStats: DimensionStat[];
};
