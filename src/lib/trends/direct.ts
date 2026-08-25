import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { buildTrendEngineEnv, getTrendEngineSettings } from "./settings";
import type { TrendEngagementMap, TrendItem, TrendReport } from "./types";

const execFileAsync = promisify(execFile);

const DEFAULT_SKILL_DIR = "/Users/likang/geminicode/xy/last30days-skill";
const DIRECT_WINDOW_DAYS = 7;

const SOURCE_WEIGHTS: Record<string, number> = {
  x: 1.45,
  google_trends: 1.35,
  google_news: 1.2,
  hackernews: 1.1,
  reddit: 1,
};

interface SourceResult {
  source: string;
  items: TrendItem[];
  status: "ok" | "no-results" | "error" | "skipped";
}

interface RssItem {
  title: string;
  link: string;
  description: string;
  pubDate: string;
  approxTraffic?: string;
  newsTitle?: string;
  newsUrl?: string;
}

function sourceWeight(source: string): number {
  return SOURCE_WEIGHTS[source] ?? 1;
}

function engagementTotal(map: TrendEngagementMap): number {
  return Object.values(map)
    .flatMap((counters) => Object.values(counters))
    .reduce((sum, value) => sum + value, 0);
}

function isoDate(value: string | undefined | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function rssItems(xml: string): RssItem[] {
  const items: RssItem[] = [];
  const itemPattern = /<item>([\s\S]*?)<\/item>/g;
  let match: RegExpExecArray | null;
  while ((match = itemPattern.exec(xml))) {
    const block = match[1];
    const pick = (tag: string) => {
      const value = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i"));
      return value ? decodeXml(value[1]).trim() : "";
    };
    items.push({
      title: pick("title"),
      link: pick("link"),
      description: pick("description"),
      pubDate: pick("pubDate"),
      approxTraffic: pick("ht:approx_traffic"),
      newsTitle: pick("ht:news_item_title"),
      newsUrl: pick("ht:news_item_url"),
    });
  }
  return items.filter((item) => item.title || item.link);
}

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

async function fetchText(url: string, timeoutMs = 8000): Promise<string> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124 Safari/537.36",
      Accept: "application/rss+xml, application/xml, text/xml, */*",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

async function fetchGoogleTrends(keyword: string): Promise<SourceResult> {
  if (keyword) return { source: "google_trends", items: [], status: "skipped" };
  const xml = await fetchText("https://trends.google.com/trending/rss?geo=US");
  const items = rssItems(xml).slice(0, 15).map((entry, index) => {
    const traffic = Number(entry.approxTraffic?.match(/\d+/)?.[0] ?? 0);
    const newsTitle = entry.newsTitle || entry.title;
    return {
      kind: "topic" as const,
      rank: index + 1,
      title: newsTitle || entry.title,
      summary: entry.description || newsTitle,
      sources: ["google_trends"],
      url: entry.newsUrl || entry.link || null,
      engagement: { google_trends: { searches: traffic } },
      engagementTotal: traffic,
      momentum: "new-this-week",
      velocityScore: traffic,
      score: null,
      publishedAt: isoDate(entry.pubDate),
    };
  });
  return { source: "google_trends", items, status: items.length ? "ok" : "no-results" };
}

async function fetchGoogleNews(keyword: string): Promise<SourceResult> {
  const url = keyword
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(keyword)}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`
    : "https://news.google.com/rss?hl=zh-CN&gl=CN&ceid=CN:zh-Hans";
  const xml = await fetchText(url);
  const items = rssItems(xml).slice(0, 15).map((entry, index) => ({
    kind: "topic" as const,
    rank: index + 1,
    title: entry.title,
    summary: entry.description || entry.title,
    sources: ["google_news"],
    url: entry.link || null,
    engagement: { google_news: { articles: 1 } },
    engagementTotal: 1,
    momentum: "new-this-day",
    velocityScore: 50,
    score: null,
    publishedAt: isoDate(entry.pubDate),
  }));
  return { source: "google_news", items, status: items.length ? "ok" : "no-results" };
}

async function fetchHackerNews(keyword: string): Promise<SourceResult> {
  const url = keyword
    ? `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(keyword)}&tags=story&hitsPerPage=15`
    : "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=15";
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload = (await response.json()) as {
    hits?: Array<{
      objectID?: string;
      title?: string;
      url?: string;
      points?: number;
      num_comments?: number;
      created_at?: string;
      story_text?: string;
    }>;
  };
  const items = (payload.hits ?? []).map((hit, index) => {
    const points = hit.points ?? 0;
    const comments = hit.num_comments ?? 0;
    const engagement = { hackernews: { points, comments } };
    return {
      kind: "topic" as const,
      rank: index + 1,
      title: hit.title ?? "Hacker News story",
      summary: hit.story_text?.slice(0, 240) ?? hit.title ?? "",
      sources: ["hackernews"],
      url: hit.url ?? (hit.objectID ? `https://news.ycombinator.com/item?id=${hit.objectID}` : null),
      engagement,
      engagementTotal: points + comments,
      momentum: "new-this-week",
      velocityScore: points + comments,
      score: null,
      publishedAt: isoDate(hit.created_at),
    };
  });
  return { source: "hackernews", items, status: items.length ? "ok" : "no-results" };
}

async function fetchX(keyword: string, skillDir: string, env: Record<string, string>): Promise<SourceResult> {
  const script = path.join(skillDir, "skills/last30days/scripts/lib/vendor/bird-search/bird-search.mjs");
  const since = new Date(Date.now() - DIRECT_WINDOW_DAYS * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const query = keyword ? `${keyword} since:${since}` : `breaking min_faves:500 since:${since}`;
  try {
    const { stdout } = await execFileAsync("node", [script, query, "--count", "15", "--json"], {
      timeout: 12000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, ...env, BIRD_DISABLE_BROWSER_COOKIES: "1" },
    });
    const tweets = JSON.parse(stdout) as Array<{
      id?: string;
      text?: string;
      createdAt?: string;
      replyCount?: number;
      retweetCount?: number;
      likeCount?: number;
      author?: { username?: string };
    }>;
    const items = tweets.map((tweet, index) => {
      const engagement = {
        x: {
          likes: tweet.likeCount ?? 0,
          replies: tweet.replyCount ?? 0,
          reposts: tweet.retweetCount ?? 0,
        },
      };
      const title = (tweet.text ?? "").split("\n")[0]?.slice(0, 90) || "X post";
      return {
        kind: "topic" as const,
        rank: index + 1,
        title,
        summary: tweet.text ?? "",
        sources: ["x"],
        url: tweet.id && tweet.author?.username ? `https://x.com/${tweet.author.username}/status/${tweet.id}` : null,
        engagement,
        engagementTotal: engagementTotal(engagement),
        momentum: "new-this-day",
        velocityScore: engagementTotal(engagement),
        score: null,
        publishedAt: isoDate(tweet.createdAt),
      };
    });
    return { source: "x", items, status: items.length ? "ok" : "no-results" };
  } catch {
    return { source: "x", items: [], status: "error" };
  }
}

function mergeAndRank(results: SourceResult[]): TrendItem[] {
  const items = results.flatMap((result) => result.items);
  return items
    .map((item) => {
      const source = item.sources[0] ?? "web";
      const ageHours = item.publishedAt ? (Date.now() - new Date(item.publishedAt).getTime()) / 36e5 : 72;
      const freshness = Math.max(0, 1 - ageHours / (DIRECT_WINDOW_DAYS * 24));
      const engagement = Math.log10(1 + item.engagementTotal) / 5;
      const score = sourceWeight(source) * (0.6 + 0.25 * freshness + 0.15 * engagement);
      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ item, score }, index) => ({ ...item, rank: index + 1, score }));
}

export async function runDirectTrendSearch(topic: string): Promise<TrendReport> {
  const keyword = topic.trim();
  const settings = await getTrendEngineSettings();
  const skillDir = settings.trends_skill_dir?.trim() || DEFAULT_SKILL_DIR;
  const env = await buildTrendEngineEnv();

  const settled = await Promise.allSettled([
    fetchX(keyword, skillDir, env),
    fetchGoogleTrends(keyword),
    fetchGoogleNews(keyword),
    fetchHackerNews(keyword),
  ]);

  const results = settled.map((result, index) => {
    const source = ["x", "google_trends", "google_news", "hackernews"][index];
    if (result.status === "fulfilled") return result.value;
    return { source, items: [], status: "error" as const };
  });

  const sourceStatus: Record<string, string> = Object.fromEntries(
    results.map((result) => [result.source, result.status]),
  );
  sourceStatus.reddit = "unavailable";

  return {
    mode: "discover",
    topic: keyword,
    windowDays: DIRECT_WINDOW_DAYS,
    sourceStatus,
    items: mergeAndRank(results),
  };
}
