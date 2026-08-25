export type TrendRunMode = "topic" | "discover";

export interface TrendEngagementMap {
  [source: string]: Record<string, number>;
}

export interface TrendItem {
  kind: "cluster" | "topic";
  rank: number;
  title: string;
  summary: string;
  sources: string[];
  url: string | null;
  engagement: TrendEngagementMap;
  engagementTotal: number;
  momentum: string | null;
  velocityScore: number | null;
  score: number | null;
  publishedAt: string | null;
}

export interface TrendReport {
  mode: TrendRunMode;
  topic: string;
  windowDays: number;
  sourceStatus: Record<string, string>;
  items: TrendItem[];
}

export interface SynthesizedCard {
  index: number;
  title: string;
  summary: string;
  whyHot: string;
}

export interface TrendFeedItemDTO {
  id: string;
  queryId: string;
  kind: string;
  rank: number;
  title: string;
  summary: string;
  whyHot: string;
  sources: string[];
  url: string | null;
  engagement: TrendEngagementMap;
  engagementTotal: number;
  momentum: string | null;
  velocityScore: number | null;
  score: number | null;
  publishedAt: string | null;
  createdAt: string;
  query: {
    id: string;
    mode: string;
    topic: string;
    status: string;
    createdAt: string;
  };
}
