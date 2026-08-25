export const DISCOVER_PLATFORMS = ["tiktok", "youtube", "reddit", "instagram", "pinterest", "google"] as const;

export type DiscoverPlatform = (typeof DISCOVER_PLATFORMS)[number];
export type DiscoverPlatformOrOverview = DiscoverPlatform | "overview";
export type DiscoverMode = "trending" | "search";
export type DiscoverMediaType = "video" | "image" | "article";

export interface DiscoverAuthor {
  name: string;
  handle?: string;
  url?: string;
  avatarUrl?: string;
}

export interface DiscoverMetric {
  label: string;
  value: string;
}

export interface DiscoverCard {
  id: string;
  platform: DiscoverPlatform;
  mediaType: DiscoverMediaType;
  title: string;
  summary?: string;
  url: string;
  thumbnailUrl?: string;
  videoUrl?: string;
  author?: DiscoverAuthor;
  metrics: DiscoverMetric[];
  publishedAt?: string;
  durationLabel?: string;
  tags?: string[];
}

export interface DiscoverSection {
  platform: DiscoverPlatform;
  cards: DiscoverCard[];
  error?: string;
}

export interface DiscoverResult {
  platform: DiscoverPlatformOrOverview;
  mode: DiscoverMode;
  cards: DiscoverCard[];
  sections?: DiscoverSection[];
  cursor?: string | null;
}

export interface DiscoverQuery {
  platform: DiscoverPlatformOrOverview;
  mode: DiscoverMode;
  query?: string;
  cursor?: string;
}
