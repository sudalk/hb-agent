import { DISCOVER_PLATFORMS, type DiscoverCard, type DiscoverPlatform, type DiscoverQuery, type DiscoverResult, type DiscoverSection } from "./types";
import { fetchScrapeCreators } from "./scrapecreators";

type RecordValue = Record<string, unknown>;

function record(value: unknown): RecordValue | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as RecordValue) : null;
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.replace(/\s+/g, " ").trim();
  return trimmed.length ? trimmed : undefined;
}

function numberValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[^0-9.]/g, ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function firstUrl(value: unknown): string | undefined {
  if (typeof value === "string" && value.startsWith("http")) return value;
  const item = array(value)[0];
  if (typeof item === "string" && item.startsWith("http")) return item;
  if (record(item)?.url && typeof record(item)?.url === "string") return record(item)?.url as string;
  return undefined;
}

function nestedUrl(value: unknown): string | undefined {
  const node = record(value);
  return firstUrl(node?.url_list) ?? text(node?.url) ?? text(node?.uri);
}

function compact(value: string | undefined, max = 260): string | undefined {
  if (!value) return undefined;
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function metric(label: string, value: unknown): { label: string; value: string } | undefined {
  const parsed = numberValue(value);
  if (parsed === undefined) return undefined;
  return { label, value: formatCount(parsed) };
}

function formatCount(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(Math.round(value));
}

function dateFromSeconds(value: unknown): string | undefined {
  const seconds = numberValue(value);
  return seconds ? new Date(seconds * 1000).toISOString() : undefined;
}

function normalizeDate(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function dedupe(cards: DiscoverCard[]): DiscoverCard[] {
  const seen = new Set<string>();
  return cards.filter((card) => {
    if (!card.id || seen.has(card.id)) return false;
    seen.add(card.id);
    return true;
  });
}

async function fetchTikTok(query: DiscoverQuery, apiKey: string): Promise<DiscoverResult> {
  const isSearch = query.mode === "search";
  const path = isSearch ? "/v1/tiktok/search/keyword" : "/v1/tiktok/get-trending-feed";
  const data = await fetchScrapeCreators<RecordValue>(path, {
    region: "US",
    query: isSearch ? query.query : undefined,
    date_posted: isSearch ? "this-week" : undefined,
    sort_by: isSearch ? "relevance" : undefined,
    cursor: isSearch ? query.cursor : undefined,
    trim: false,
  }, apiKey);

  const rawItems = array(isSearch ? data.search_item_list : data.aweme_list);
  const cards = rawItems.map((item): DiscoverCard => {
    const post = record(item) ?? {};
    const video = record(post.video);
    const statistics = record(post.statistics);
    const author = record(post.author);
    const image = record(array(record(post.image_post_info)?.images)[0]);
    const displayImage = record(image?.display_image);
    const id = text(post.aweme_id) ?? text(post.id) ?? `${Date.now()}-${Math.random()}`;
    const handle = text(author?.unique_id) ?? text(author?.uniqueId);
    const videoUrl =
      nestedUrl(video?.play_addr) ??
      nestedUrl(record(array(video?.bit_rate)[0])?.play_addr);
    const thumbnailUrl =
      nestedUrl(video?.cover) ??
      nestedUrl(video?.origin_cover) ??
      nestedUrl(video?.ai_dynamic_cover) ??
      nestedUrl(displayImage);

    return {
      id,
      platform: "tiktok",
      mediaType: "video",
      title: compact(text(post.desc), 140) ?? "TikTok 视频",
      summary: compact(text(post.desc)),
      url:
        text(post.share_url) ??
        (handle ? `https://www.tiktok.com/@${handle}/video/${id}` : `https://www.tiktok.com/search?q=${encodeURIComponent(query.query ?? "")}`),
      thumbnailUrl,
      videoUrl,
      author: author
        ? {
            name: text(author.nickname) ?? handle ?? "TikTok creator",
            handle: handle ? `@${handle}` : undefined,
            avatarUrl: nestedUrl(author.avatar_thumb) ?? nestedUrl(author.avatar_medium),
          }
        : undefined,
      metrics: [
        metric("播放", statistics?.play_count),
        metric("点赞", statistics?.digg_count),
        metric("评论", statistics?.comment_count),
        metric("分享", statistics?.share_count),
      ].filter((item): item is { label: string; value: string } => Boolean(item)),
      publishedAt: dateFromSeconds(post.create_time),
    };
  });

  return { platform: "tiktok", mode: query.mode, cards: dedupe(cards), cursor: text(data.cursor) ?? null };
}

async function fetchYouTube(query: DiscoverQuery, apiKey: string): Promise<DiscoverResult> {
  const isSearch = query.mode === "search";
  const data = await fetchScrapeCreators<RecordValue>(isSearch ? "/v1/youtube/search" : "/v1/youtube/shorts/trending", {
    query: isSearch ? query.query : undefined,
    type: isSearch ? "videos" : undefined,
    sortBy: isSearch ? "relevance" : undefined,
    uploadDate: isSearch ? "this_month" : undefined,
    region: "US",
    continuationToken: isSearch ? query.cursor : undefined,
  }, apiKey);

  const rawItems = isSearch ? [...array(data.videos), ...array(data.shorts)] : array(data.shorts);
  const cards = rawItems.map((item): DiscoverCard => {
    const video = record(item) ?? {};
    const channel = record(video.channel);
    const viewCount = numberValue(video.viewCountInt);
    return {
      id: text(video.id) ?? `${Date.now()}-${Math.random()}`,
      platform: "youtube",
      mediaType: "video",
      title: compact(text(video.title), 160) ?? "YouTube 视频",
      summary: compact(text(video.description)),
      url: text(video.url) ?? `https://www.youtube.com/watch?v=${text(video.id) ?? ""}`,
      thumbnailUrl: firstUrl(video.thumbnail),
      author: channel
        ? {
            name: text(channel.title) ?? text(channel.handle) ?? "YouTube channel",
            handle: text(channel.handle),
            url: text(channel.url),
            avatarUrl: firstUrl(channel.thumbnail),
          }
        : undefined,
      metrics: [
        metric("观看", viewCount ?? video.viewCountText),
        metric("点赞", video.likeCountInt ?? video.likeCountText),
        metric("评论", video.commentCountInt ?? video.commentCountText),
      ].filter((item): item is { label: string; value: string } => Boolean(item)),
      publishedAt: normalizeDate(video.publishedTime ?? video.publishDate),
      durationLabel: text(video.durationFormatted) ?? text(video.lengthText),
      tags: array(video.keywords).map((keyword) => text(keyword)).filter((keyword): keyword is string => Boolean(keyword)),
    };
  });

  return { platform: "youtube", mode: query.mode, cards: dedupe(cards), cursor: text(data.continuationToken) ?? null };
}

async function fetchReddit(query: DiscoverQuery, apiKey: string): Promise<DiscoverResult> {
  const isSearch = query.mode === "search";
  const data = await fetchScrapeCreators<RecordValue>(isSearch ? "/v1/reddit/search" : "/v1/reddit/subreddit", {
    query: isSearch ? query.query : undefined,
    subreddit: isSearch ? undefined : "popular",
    sort: isSearch ? "relevance" : "hot",
    timeframe: isSearch ? "week" : "day",
    after: query.cursor,
    trim: false,
  }, apiKey);

  const cards = array(data.posts).map((item): DiscoverCard => {
    const post = record(item) ?? {};
    const preview = record(post.preview);
    const image = record(array(preview?.images)[0]);
    const source = record(image?.source);
    const thumbnail = firstUrl(source?.url) ?? (text(post.thumbnail)?.startsWith("http") ? text(post.thumbnail) : undefined);
    const authorHandle = text(post.author);
    return {
      id: text(post.id) ?? `${Date.now()}-${Math.random()}`,
      platform: "reddit",
      mediaType: post.is_video === true ? "video" : thumbnail ? "image" : "article",
      title: compact(text(post.title), 180) ?? "Reddit 帖子",
      summary: compact(text(post.selftext)),
      url: text(post.url) ?? `https://www.reddit.com/${text(post.permalink) ?? ""}`,
      thumbnailUrl: thumbnail?.replace(/&amp;/g, "&"),
      author: authorHandle ? { name: authorHandle, handle: `u/${authorHandle}`, url: `https://www.reddit.com/user/${authorHandle}` } : undefined,
      metrics: [
        metric("热度", post.score ?? post.ups),
        metric("评论", post.num_comments),
        metric("赞同率", numberValue(post.upvote_ratio) !== undefined ? numberValue(post.upvote_ratio)! * 100 : undefined),
      ].filter((item): item is { label: string; value: string } => Boolean(item)),
      publishedAt: dateFromSeconds(post.created_utc ?? post.created),
      tags: text(post.subreddit) ? [`r/${text(post.subreddit)}`] : undefined,
    };
  });

  return { platform: "reddit", mode: query.mode, cards: dedupe(cards), cursor: text(data.after) ?? null };
}

async function fetchInstagram(query: DiscoverQuery, apiKey: string): Promise<DiscoverResult> {
  const isSearch = query.mode === "search";
  const data = await fetchScrapeCreators<RecordValue>(isSearch ? "/v2/instagram/reels/search" : "/v1/instagram/reels/trending", {
    query: isSearch ? query.query : undefined,
    date_posted: isSearch ? "last-week" : undefined,
    page: isSearch ? query.cursor : undefined,
  }, apiKey);

  const rawItems = isSearch ? array(data.reels) : array(record(data.data)?.reels);
  const cards = rawItems.map((item): DiscoverCard => {
    const reel = record(item) ?? {};
    const owner = record(reel.user ?? reel.owner);
    const imageVersions = record(reel.image_versions2);
    const candidate = record(array(imageVersions?.candidates)[0]);
    const handle = text(owner?.username);
    const videoVersions = array(record(reel.video_versions));
    const videoUrl =
      text(reel.video_url) ??
      videoVersions
        .map((version) => record(version)?.url)
        .find((url): url is string => typeof url === "string");
    return {
      id: text(reel.id) ?? text(reel.pk) ?? `${Date.now()}-${Math.random()}`,
      platform: "instagram",
      mediaType: "video",
      title: compact(text(reel.caption), 140) ?? "Instagram Reel",
      summary: compact(text(reel.caption)),
      url: text(reel.url) ?? (text(reel.shortcode) ? `https://www.instagram.com/reel/${text(reel.shortcode)}/` : "https://www.instagram.com/reels/"),
      thumbnailUrl: firstUrl(reel.image_url) ?? text(reel.thumbnail_src) ?? text(reel.display_url) ?? firstUrl(candidate?.url),
      videoUrl,
      author: owner
        ? {
            name: text(owner.full_name) ?? handle ?? "Instagram creator",
            handle: handle ? `@${handle}` : undefined,
            avatarUrl: firstUrl(owner.profile_pic_url),
          }
        : undefined,
      metrics: [
        metric("播放", reel.play_count ?? reel.ig_play_count),
        metric("点赞", reel.like_count),
        metric("评论", reel.comment_count),
      ].filter((item): item is { label: string; value: string } => Boolean(item)),
      publishedAt: normalizeDate(reel.taken_at),
      durationLabel: numberValue(reel.video_duration) ? `${Math.round(numberValue(reel.video_duration)!)}s` : undefined,
    };
  });

  const nextPage = isSearch ? String((numberValue(query.cursor) ?? 1) + 1) : null;
  return { platform: "instagram", mode: query.mode, cards: dedupe(cards), cursor: text(data.page) ?? nextPage };
}

async function fetchPinterest(query: DiscoverQuery, apiKey: string): Promise<DiscoverResult> {
  const effectiveQuery = query.mode === "search" ? query.query : "trending";
  const data = await fetchScrapeCreators<RecordValue>("/v1/pinterest/search", {
    query: effectiveQuery,
    cursor: query.cursor,
    trim: false,
  }, apiKey);

  const cards = array(data.pins).map((item): DiscoverCard => {
    const pin = record(item) ?? {};
    const pinner = record(pin.pinner);
    const images = record(pin.images);
    const original = record(images?.orig);
    const medium = record(images?.["736x"]);
    const handle = text(pinner?.username);
    return {
      id: text(pin.id) ?? `${Date.now()}-${Math.random()}`,
      platform: "pinterest",
      mediaType: "image",
      title: compact(text(pin.title) ?? text(pin.description), 140) ?? "Pinterest Pin",
      summary: compact(text(pin.description)),
      url: text(pin.url) ?? `https://www.pinterest.com/pin/${text(pin.id) ?? ""}`,
      thumbnailUrl: firstUrl(original?.url) ?? firstUrl(medium?.url),
      author: pinner
        ? {
            name: text(pinner.full_name) ?? handle ?? "Pinterest pinner",
            handle: handle ? `@${handle}` : undefined,
            avatarUrl: firstUrl(pinner.image_medium_url) ?? firstUrl(pinner.image_large_url),
          }
        : undefined,
      metrics: [metric("关注者", pinner?.follower_count)].filter((item): item is { label: string; value: string } => Boolean(item)),
      publishedAt: normalizeDate(pin.created_at),
    };
  });

  return { platform: "pinterest", mode: query.mode, cards: dedupe(cards), cursor: text(data.cursor) ?? null };
}

async function fetchGoogle(query: DiscoverQuery, apiKey: string): Promise<DiscoverResult> {
  const effectiveQuery = query.mode === "search" ? query.query : "top news today";
  const page = numberValue(query.cursor) ?? 1;
  const data = await fetchScrapeCreators<RecordValue>("/v1/google/search", {
    query: effectiveQuery,
    region: "us",
    date_posted: query.mode === "search" ? "last-week" : "last-day",
    page,
  }, apiKey);

  const cards = array(data.results).map((item): DiscoverCard => {
    const result = record(item) ?? {};
    return {
      id: text(result.url) ?? `${Date.now()}-${Math.random()}`,
      platform: "google",
      mediaType: "article",
      title: compact(text(result.title), 180) ?? "搜索结果",
      summary: compact(text(result.description)),
      url: text(result.url) ?? "https://www.google.com",
      metrics: [],
    };
  });

  return { platform: "google", mode: query.mode, cards: dedupe(cards), cursor: String(page + 1) };
}

const ADAPTERS: Record<DiscoverPlatform, (query: DiscoverQuery, apiKey: string) => Promise<DiscoverResult>> = {
  tiktok: fetchTikTok,
  youtube: fetchYouTube,
  reddit: fetchReddit,
  instagram: fetchInstagram,
  pinterest: fetchPinterest,
  google: fetchGoogle,
};

export async function fetchDiscover(query: DiscoverQuery, apiKey: string): Promise<DiscoverResult> {
  if (query.platform !== "overview") {
    if (query.mode === "search" && !query.query?.trim()) {
      return { platform: query.platform, mode: query.mode, cards: [] };
    }
    return ADAPTERS[query.platform](query, apiKey);
  }

  const sections: DiscoverSection[] = [];
  const results = await Promise.allSettled(
    DISCOVER_PLATFORMS.map((platform) => ADAPTERS[platform]({ ...query, platform }, apiKey)),
  );
  results.forEach((result, index) => {
    const platform = DISCOVER_PLATFORMS[index];
    if (result.status === "fulfilled") {
      sections.push({ platform, cards: result.value.cards.slice(0, 4) });
    } else {
      const message = result.reason instanceof Error ? result.reason.message : "数据源暂时不可用";
      sections.push({ platform, cards: [], error: message });
    }
  });

  return { platform: "overview", mode: query.mode, cards: [], sections };
}
