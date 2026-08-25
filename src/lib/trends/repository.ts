import { getCloudflareEnv } from "@/lib/cloudflare/env";
import type { SynthesizedCard, TrendFeedItemDTO, TrendReport, TrendRunMode } from "./types";

async function getPrisma() {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function buildDirectTrendCards(report: TrendReport): SynthesizedCard[] {
  return report.items.map((item, index) => {
    const sourceLabel = item.sources[0] ? `${item.sources[0]} · ` : "";
    return {
      index,
      title: item.title,
      summary: item.summary,
      whyHot: item.momentum
        ? `${sourceLabel}${item.momentum} · 速度 ${Math.round(item.velocityScore ?? 0)} · 热度 ${Math.round(item.engagementTotal)}`
        : `${sourceLabel}速度 ${Math.round(item.velocityScore ?? 0)} · 热度 ${Math.round(item.engagementTotal)}`,
    };
  });
}

export async function runTrendPipeline(
  ownerId: string,
  mode: TrendRunMode,
  topic: string,
): Promise<{ queryId: string; itemCount: number }> {
  const db = await getPrisma();
  const query = await db.trendQuery.create({
    data: { ownerId, mode, topic, status: "running" },
  });

  try {
    const report =
      mode === "discover"
        ? await import("./direct").then(({ runDirectTrendSearch }) => runDirectTrendSearch(topic))
        : await import("./engine").then(({ runTrendResearch }) => runTrendResearch(mode, topic));
    // Topic mode keeps the Agent synthesis pass; discovery is direct retrieval
    // so hot items appear as soon as the source listings are fetched.
    const cards =
      mode === "discover"
        ? buildDirectTrendCards(report)
        : await import("./synthesize").then(({ synthesizeTrendCards }) => synthesizeTrendCards(report));

    await db.trendFeedItem.createMany({
      data: report.items.map((item, index) => {
        const card = cards[index];
        return {
          queryId: query.id,
          ownerId,
          kind: item.kind,
          rank: item.rank,
          title: card?.title ?? item.title,
          summary: card?.summary ?? item.summary,
          whyHot: card?.whyHot ?? "",
          sources: JSON.stringify(item.sources),
          url: item.url,
          engagement: JSON.stringify(item.engagement),
          engagementTotal: Math.round(item.engagementTotal),
          momentum: item.momentum,
          velocityScore: item.velocityScore,
          score: item.score,
          publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
        };
      }),
    });

    await db.trendQuery.update({
      where: { id: query.id },
      data: {
        status: "done",
        sourceStatus: JSON.stringify(report.sourceStatus),
        resultCount: report.items.length,
      },
    });

    return { queryId: query.id, itemCount: report.items.length };
  } catch (error) {
    await db.trendQuery.update({
      where: { id: query.id },
      data: {
        status: "failed",
        error: error instanceof Error ? error.message : "热点研究失败",
      },
    }).catch(() => undefined);
    throw error;
  }
}

export async function listTrendFeed(ownerId: string, limit = 60): Promise<TrendFeedItemDTO[]> {
  const db = await getPrisma();
  const items = await db.trendFeedItem.findMany({
    where: { ownerId },
    // Keep the latest run first, but preserve rank order inside that run.
    orderBy: [{ query: { createdAt: "desc" } }, { rank: "asc" }],
    take: limit,
    include: { query: { select: { id: true, mode: true, topic: true, status: true, createdAt: true } } },
  });

  return items.map((item) => ({
    id: item.id,
    queryId: item.queryId,
    kind: item.kind,
    rank: item.rank,
    title: item.title,
    summary: item.summary,
    whyHot: item.whyHot,
    sources: parseJson<string[]>(item.sources, []),
    url: item.url,
    engagement: parseJson(item.engagement, {}),
    engagementTotal: item.engagementTotal,
    momentum: item.momentum,
    velocityScore: item.velocityScore,
    score: item.score,
    publishedAt: item.publishedAt?.toISOString() ?? null,
    createdAt: item.createdAt.toISOString(),
    query: {
      id: item.query.id,
      mode: item.query.mode,
      topic: item.query.topic,
      status: item.query.status,
      createdAt: item.query.createdAt.toISOString(),
    },
  }));
}

export async function listTrendQueries(ownerId: string, limit = 20) {
  const db = await getPrisma();
  return db.trendQuery.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, mode: true, topic: true, status: true, resultCount: true, error: true, createdAt: true },
  });
}

export async function listTrendSubscriptions(ownerId: string) {
  const db = await getPrisma();
  return db.trendSubscription.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
  });
}

export async function createTrendSubscription(ownerId: string, topic: string, mode: TrendRunMode) {
  const db = await getPrisma();
  const existing = await db.trendSubscription.findFirst({ where: { ownerId, topic, mode } });
  if (existing) return existing;
  return db.trendSubscription.create({ data: { ownerId, topic, mode } });
}

export async function deleteTrendSubscription(ownerId: string, id: string) {
  const db = await getPrisma();
  await db.trendSubscription.deleteMany({ where: { id, ownerId } });
}

export async function refreshTrendSubscription(ownerId: string, id: string) {
  const db = await getPrisma();
  const subscription = await db.trendSubscription.findFirst({ where: { id, ownerId } });
  if (!subscription) throw new Error("订阅不存在");

  const mode =
    getCloudflareEnv() && subscription.mode === "topic"
      ? "discover"
      : subscription.mode as TrendRunMode;
  const result = await runTrendPipeline(ownerId, mode, subscription.topic);
  await db.trendSubscription.update({
    where: { id },
    data: { lastRunAt: new Date() },
  });
  return result;
}
