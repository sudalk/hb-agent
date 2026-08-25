import { getCloudflareEnv } from "@/lib/cloudflare/env";
import { buildTrendEngineEnv, getTrendEngineSettings } from "./settings";
import type { TrendEngagementMap, TrendItem, TrendReport } from "./types";

const DEFAULT_SKILL_DIR = "/Users/likang/geminicode/xy/last30days-skill";
const DIRECT_WINDOW_DAYS = 7;
const X_BEARER_TOKEN =
  "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";
const X_SEARCH_ENDPOINT = "https://x.com/i/api/graphql/hyPfJYJ_XAtDYoslQc-Rgg/SearchTimeline";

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

interface XTweet {
  id?: string;
  text?: string;
  createdAt?: string;
  replyCount?: number;
  retweetCount?: number;
  quoteCount?: number;
  likeCount?: number;
  author?: { username?: string };
}

interface XAISearchItem {
  title: string;
  summary: string;
  url: string | null;
  likes: number;
  reposts: number;
  replies: number;
  quotes: number;
  publishedAt: string | null;
}

interface XAISearchResponse {
  items: XAISearchItem[];
}

function sourceWeight(source: string): number {
  return SOURCE_WEIGHTS[source] ?? 1;
}

function engagementTotal(map: TrendEngagementMap): number {
  return Object.values(map)
    .flatMap((counters) => Object.values(counters))
    .reduce((sum, value) => sum + value, 0);
}

function compactNumber(value: string | undefined): number {
  if (!value) return 0;
  const normalized = value.replace(/,/g, "").trim().toUpperCase();
  const match = normalized.match(/([\d.]+)\s*([KMB])?/);
  if (!match) return 0;
  const base = Number(match[1]);
  if (!Number.isFinite(base)) return 0;
  const unit = match[2];
  if (unit === "B") return base * 1_000_000_000;
  if (unit === "M") return base * 1_000_000;
  if (unit === "K") return base * 1_000;
  return base;
}

function stripHtml(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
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

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 10_000): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

async function fetchGoogleTrends(keyword: string): Promise<SourceResult> {
  if (keyword) return { source: "google_trends", items: [], status: "skipped" };
  const xml = await fetchText("https://trends.google.com/trending/rss?geo=US");
  const items = rssItems(xml).slice(0, 15).map((entry, index) => {
    const traffic = compactNumber(entry.approxTraffic);
    const newsTitle = entry.newsTitle || entry.title;
    return {
      kind: "topic" as const,
      rank: index + 1,
      title: newsTitle || entry.title,
      summary: stripHtml(entry.description) || newsTitle,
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
    summary: stripHtml(entry.description) || entry.title,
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

function xQuery(keyword: string): string {
  const since = new Date(Date.now() - DIRECT_WINDOW_DAYS * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  return keyword ? `${keyword} since:${since}` : `breaking min_faves:500 since:${since}`;
}

function xFeatures(): Record<string, boolean> {
  return {
    rweb_video_screen_enabled: false,
    rweb_cashtags_enabled: true,
    profile_label_improvements_pcf_label_in_post_enabled: true,
    responsive_web_profile_redirect_enabled: true,
    rweb_tipjar_consumption_enabled: false,
    verified_phone_label_enabled: false,
    creator_subscriptions_tweet_preview_api_enabled: true,
    responsive_web_graphql_timeline_navigation_enabled: true,
    premium_content_api_read_enabled: false,
    communities_web_enable_tweet_community_results_fetch: true,
    c9s_tweet_anatomy_moderator_badge_enabled: true,
    responsive_web_grok_analyze_button_fetch_trends_enabled: false,
    responsive_web_grok_analyze_post_followups_enabled: true,
    rweb_cashtags_composer_attachment_enabled: true,
    responsive_web_jetfuel_frame: true,
    responsive_web_grok_share_attachment_enabled: true,
    responsive_web_grok_annotations_enabled: true,
    articles_preview_enabled: true,
    responsive_web_edit_tweet_api_enabled: true,
    rweb_conversational_replies_downvote_enabled: false,
    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
    view_counts_everywhere_api_enabled: true,
    longform_notetweets_consumption_enabled: true,
    responsive_web_twitter_article_tweet_consumption_enabled: true,
    content_disclosure_indicator_enabled: true,
    content_disclosure_ai_generated_indicator_enabled: true,
    responsive_web_grok_show_grok_translated_post: true,
    responsive_web_grok_analysis_button_from_backend: true,
    post_ctas_fetch_enabled: false,
    freedom_of_speech_not_reach_fetch_enabled: true,
    standardized_nudges_misinfo: true,
    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
    longform_notetweets_rich_text_read_enabled: true,
    longform_notetweets_inline_media_enabled: false,
    responsive_web_grok_image_annotation_enabled: true,
    responsive_web_grok_imagine_annotation_enabled: true,
    responsive_web_grok_community_note_auto_translation_is_enabled: true,
    responsive_web_enhance_cards_enabled: false,
  };
}

function collectXTweets(node: unknown, output: XTweet[], seen: Set<string>): void {
  if (!node || typeof node !== "object") return;
  const record = node as Record<string, unknown>;
  const legacy = record.legacy as Record<string, unknown> | undefined;
  const id = typeof record.rest_id === "string" ? record.rest_id : undefined;
  const text = typeof legacy?.full_text === "string" ? legacy.full_text : undefined;

  if (id && text && !seen.has(id)) {
    const core = record.core as Record<string, unknown> | undefined;
    const userResults = core?.user_results as Record<string, unknown> | undefined;
    const userResult = userResults?.result as Record<string, unknown> | undefined;
    const userLegacy = userResult?.legacy as Record<string, unknown> | undefined;
    output.push({
      id,
      text,
      createdAt: typeof legacy?.created_at === "string" ? legacy.created_at : undefined,
      replyCount: typeof legacy?.reply_count === "number" ? legacy.reply_count : 0,
      retweetCount: typeof legacy?.retweet_count === "number" ? legacy.retweet_count : 0,
      quoteCount: typeof legacy?.quote_count === "number" ? legacy.quote_count : 0,
      likeCount: typeof legacy?.favorite_count === "number" ? legacy.favorite_count : 0,
      author: {
        username: typeof userLegacy?.screen_name === "string" ? userLegacy.screen_name : undefined,
      },
    });
    seen.add(id);
  }

  for (const value of Object.values(record)) {
    if (Array.isArray(value)) {
      for (const entry of value) collectXTweets(entry, output, seen);
    } else if (value && typeof value === "object") {
      collectXTweets(value, output, seen);
    }
  }
}

function xItemsFromTweets(tweets: XTweet[]): TrendItem[] {
  return tweets.slice(0, 15).map((tweet, index) => {
    const engagement = {
      x: {
        likes: tweet.likeCount ?? 0,
        replies: tweet.replyCount ?? 0,
        reposts: tweet.retweetCount ?? 0,
        quotes: tweet.quoteCount ?? 0,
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
}

function configuredValue(settings: Record<string, string>, key: string, envName: string): string {
  const cfEnv = getCloudflareEnv() as Record<string, string | undefined> | null;
  return settings[key]?.trim() || process.env[envName]?.trim() || cfEnv?.[envName]?.trim() || "";
}

function parseJsonPayload<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    const start = value.indexOf("{");
    const end = value.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(value.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function extractXAIOutputText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const record = payload as Record<string, unknown>;
  if (typeof record.output_text === "string") return record.output_text;

  if (Array.isArray(record.output)) {
    for (const part of record.output) {
      if (!part || typeof part !== "object") continue;
      const partRecord = part as Record<string, unknown>;
      if (typeof partRecord.text === "string") return partRecord.text;
      if (Array.isArray(partRecord.content)) {
        for (const content of partRecord.content) {
          if (content && typeof content === "object" && typeof (content as Record<string, unknown>).text === "string") {
            return (content as Record<string, unknown>).text as string;
          }
        }
      }
    }
  }

  if (Array.isArray(record.choices)) {
    const choice = record.choices[0] as Record<string, unknown> | undefined;
    const message = choice?.message as Record<string, unknown> | undefined;
    if (typeof message?.content === "string") return message.content;
  }

  return "";
}

async function fetchXAI(keyword: string, settings: Record<string, string>): Promise<SourceResult> {
  const apiKey = configuredValue(settings, "xai_api_key", "XAI_API_KEY");
  if (!apiKey) return { source: "x", items: [], status: "skipped" };

  const schema = {
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            title: { type: "string" },
            summary: { type: "string" },
            url: { type: "string" },
            likes: { type: "number" },
            reposts: { type: "number" },
            replies: { type: "number" },
            quotes: { type: "number" },
            publishedAt: { type: "string" },
          },
          required: ["title", "summary", "url", "likes", "reposts", "replies", "quotes", "publishedAt"],
          additionalProperties: false,
        },
      },
    },
    required: ["items"],
    additionalProperties: false,
  };

  const prompt = keyword
    ? `Search X for the most relevant and highest-engagement posts about "${keyword}" from the last 7 days. Return up to 15 posts, preferring original posts with public URLs.`
    : "Search X for the highest-engagement breaking posts from the last 7 days. Return up to 15 posts, preferring original posts with public URLs.";

  const payload = await fetchJson<unknown>(
    "https://api.x.ai/v1/responses",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "grok-4.6",
        input: [
          {
            role: "system",
            content:
              "You are an X search assistant. Use the x_search tool. Return only the JSON object defined by response_format. Do not add commentary.",
          },
          { role: "user", content: prompt },
        ],
        tools: [{ type: "x_search" }],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "x_search_results",
            schema,
            strict: true,
          },
        },
      }),
    },
    30_000,
  );

  const parsed = parseJsonPayload<XAISearchResponse>(extractXAIOutputText(payload));
  const items = (parsed?.items ?? []).slice(0, 15).map((item, index) => {
    const engagement = {
      x: {
        likes: Math.max(0, Math.round(item.likes ?? 0)),
        replies: Math.max(0, Math.round(item.replies ?? 0)),
        reposts: Math.max(0, Math.round(item.reposts ?? 0)),
        quotes: Math.max(0, Math.round(item.quotes ?? 0)),
      },
    };
    return {
      kind: "topic" as const,
      rank: index + 1,
      title: item.title?.slice(0, 120) || "X post",
      summary: item.summary || item.title || "",
      sources: ["x"],
      url: item.url || null,
      engagement,
      engagementTotal: engagementTotal(engagement),
      momentum: "new-this-week",
      velocityScore: engagementTotal(engagement),
      score: null,
      publishedAt: isoDate(item.publishedAt),
    };
  });

  return { source: "x", items, status: items.length ? "ok" : "no-results" };
}

async function fetchXWeb(keyword: string, settings: Record<string, string>): Promise<SourceResult> {
  const authToken = configuredValue(settings, "x_auth_token", "AUTH_TOKEN");
  const ct0 = configuredValue(settings, "x_ct0", "CT0");
  if (!authToken || !ct0) return { source: "x", items: [], status: "skipped" };

  const variables = {
    rawQuery: xQuery(keyword),
    count: 20,
    querySource: "typed_query",
    product: "Top",
    withGrokTranslatedBio: true,
    withQuickPromoteEligibilityTweetFields: false,
  };
  const url = `${X_SEARCH_ENDPOINT}?variables=${encodeURIComponent(JSON.stringify(variables))}&features=${encodeURIComponent(JSON.stringify(xFeatures()))}`;
  const payload = await fetchJson<unknown>(
    url,
    {
      headers: {
        authorization: `Bearer ${X_BEARER_TOKEN}`,
        "content-type": "application/json",
        "x-csrf-token": ct0,
        "x-twitter-active-user": "yes",
        "x-twitter-auth-type": "OAuth2Session",
        "x-twitter-client-language": "zh-cn",
        referer: `https://x.com/search?q=${encodeURIComponent(variables.rawQuery)}&src=typed_query`,
        cookie: `auth_token=${authToken}; ct0=${ct0}`,
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36",
      },
    },
    12_000,
  );
  const tweets: XTweet[] = [];
  collectXTweets(payload, tweets, new Set());
  const items = xItemsFromTweets(tweets);
  return { source: "x", items, status: items.length ? "ok" : "no-results" };
}

async function fetchXLocal(keyword: string, skillDir: string, env: Record<string, string>): Promise<SourceResult> {
  const [{ execFile }, path, { promisify }] = await Promise.all([
    import("node:child_process"),
    import("node:path"),
    import("node:util"),
  ]);
  const execFileAsync = promisify(execFile);
  const script = path.join(skillDir, "skills/last30days/scripts/lib/vendor/bird-search/bird-search.mjs");
  const query = xQuery(keyword);
  try {
    const { stdout } = await execFileAsync("node", [script, query, "--count", "15", "--json"], {
      timeout: 12000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, ...env, BIRD_DISABLE_BROWSER_COOKIES: "1" },
    });
    const items = xItemsFromTweets(JSON.parse(stdout) as XTweet[]);
    return { source: "x", items, status: items.length ? "ok" : "no-results" };
  } catch {
    return { source: "x", items: [], status: "error" };
  }
}

async function fetchX(keyword: string, settings: Record<string, string>, env: Record<string, string>): Promise<SourceResult> {
  if (configuredValue(settings, "xai_api_key", "XAI_API_KEY")) {
    try {
      return await fetchXAI(keyword, settings);
    } catch {
      if (getCloudflareEnv()) return { source: "x", items: [], status: "error" };
    }
  }

  if (configuredValue(settings, "x_auth_token", "AUTH_TOKEN") && configuredValue(settings, "x_ct0", "CT0")) {
    try {
      return await fetchXWeb(keyword, settings);
    } catch {
      if (getCloudflareEnv()) return { source: "x", items: [], status: "error" };
    }
  }

  if (getCloudflareEnv()) return { source: "x", items: [], status: "skipped" };
  const skillDir = settings.trends_skill_dir?.trim() || DEFAULT_SKILL_DIR;
  return fetchXLocal(keyword, skillDir, env);
}

function mergeAndRank(results: SourceResult[]): TrendItem[] {
  const groups = new Map<string, Array<{ item: TrendItem; score: number }>>();

  for (const result of results) {
    for (const item of result.items) {
      const source = item.sources[0] ?? "web";
      const ageHours = item.publishedAt ? (Date.now() - new Date(item.publishedAt).getTime()) / 36e5 : 72;
      const freshness = Math.max(0, 1 - ageHours / (DIRECT_WINDOW_DAYS * 24));
      const engagement = Math.log10(1 + item.engagementTotal) / 5;
      const score = sourceWeight(source) * (0.6 + 0.25 * freshness + 0.15 * engagement);
      const group = groups.get(source) ?? [];
      group.push({ item, score });
      groups.set(source, group);
    }
  }

  const orderedGroups = Array.from(groups.values())
    .map((group) => group.sort((a, b) => b.score - a.score))
    .sort((a, b) => (b[0]?.score ?? 0) - (a[0]?.score ?? 0));

  const merged: Array<{ item: TrendItem; score: number }> = [];
  const maxItems = results.reduce((sum, result) => sum + result.items.length, 0);
  let cursor = 0;
  while (merged.length < maxItems) {
    let advanced = false;
    for (const group of orderedGroups) {
      if (cursor < group.length) {
        merged.push(group[cursor]);
        advanced = true;
      }
    }
    if (!advanced) break;
    cursor += 1;
  }

  return merged.map(({ item, score }, index) => ({ ...item, rank: index + 1, score }));
}

export async function runDirectTrendSearch(topic: string): Promise<TrendReport> {
  const keyword = topic.trim();
  const settings = await getTrendEngineSettings();
  const env = await buildTrendEngineEnv();

  const settled = await Promise.allSettled([
    fetchX(keyword, settings, env),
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
