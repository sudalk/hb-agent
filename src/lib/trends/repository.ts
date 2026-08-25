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

function toIsoString(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

async function d1All<T>(sql: string, ...bindings: unknown[]): Promise<T[]> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return [];
  const { results } = await db.prepare(sql).bind(...bindings).all<T>();
  return results ?? [];
}

async function d1First<T>(sql: string, ...bindings: unknown[]): Promise<T | null> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return null;
  return db.prepare(sql).bind(...bindings).first<T>();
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

type TrendFeedD1Row = {
  id: string;
  queryId: string;
  kind: string;
  rank: number;
  title: string;
  summary: string;
  whyHot: string;
  sources: string;
  url: string | null;
  engagement: string;
  engagementTotal: number;
  momentum: string | null;
  velocityScore: number | null;
  score: number | null;
  publishedAt: string | null;
  createdAt: string;
  queryMode: string;
  queryTopic: string;
  queryStatus: string;
  queryCreatedAt: string;
};

function mapTrendFeedD1Row(row: TrendFeedD1Row): TrendFeedItemDTO {
  return {
    id: row.id,
    queryId: row.queryId,
    kind: row.kind,
    rank: row.rank,
    title: row.title,
    summary: row.summary,
    whyHot: row.whyHot,
    sources: parseJson<string[]>(row.sources, []),
    url: row.url,
    engagement: parseJson(row.engagement, {}),
    engagementTotal: row.engagementTotal,
    momentum: row.momentum,
    velocityScore: row.velocityScore,
    score: row.score,
    publishedAt: toIsoString(row.publishedAt),
    createdAt: toIsoString(row.createdAt) ?? new Date(0).toISOString(),
    query: {
      id: row.queryId,
      mode: row.queryMode,
      topic: row.queryTopic,
      status: row.queryStatus,
      createdAt: toIsoString(row.queryCreatedAt) ?? new Date(0).toISOString(),
    },
  };
}

function interleaveBySource(items: TrendFeedItemDTO[]): TrendFeedItemDTO[] {
  const groups = new Map<string, TrendFeedItemDTO[]>();
  for (const item of items) {
    const source = item.sources[0] ?? "web";
    const group = groups.get(source) ?? [];
    group.push(item);
    groups.set(source, group);
  }

  const orderedGroups = Array.from(groups.values()).sort((a, b) => {
    const aTime = new Date(a[0]?.query.createdAt ?? 0).getTime();
    const bTime = new Date(b[0]?.query.createdAt ?? 0).getTime();
    return bTime - aTime;
  });

  const merged: TrendFeedItemDTO[] = [];
  let cursor = 0;
  while (merged.length < items.length) {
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

  return merged;
}

export async function runTrendPipeline(
  ownerId: string,
  mode: TrendRunMode,
  topic: string,
): Promise<{ queryId: string; itemCount: number }> {
  const d1 = getCloudflareEnv()?.DB;
  if (d1) {
    const queryId = crypto.randomUUID();
    const now = new Date().toISOString();
    await d1
      .prepare(
        'INSERT INTO "TrendQuery" (id, ownerId, mode, topic, status, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(queryId, ownerId, mode, topic, "running", now, now)
      .run();

    try {
      const report =
        mode === "discover"
          ? await import("./direct").then(({ runDirectTrendSearch }) => runDirectTrendSearch(topic))
          : await import("./engine").then(({ runTrendResearch }) => runTrendResearch(mode, topic));
      const cards =
        mode === "discover"
          ? buildDirectTrendCards(report)
          : await import("./synthesize").then(({ synthesizeTrendCards }) => synthesizeTrendCards(report));

      for (const item of report.items) {
        const card = cards[item.rank - 1] ?? cards.find((entry) => entry.index === item.rank - 1);
        await d1
          .prepare(
            'INSERT INTO "TrendFeedItem" (id, queryId, ownerId, kind, rank, title, summary, whyHot, sources, url, engagement, engagementTotal, momentum, velocityScore, score, publishedAt, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            crypto.randomUUID(),
            queryId,
            ownerId,
            item.kind,
            item.rank,
            card?.title ?? item.title,
            card?.summary ?? item.summary,
            card?.whyHot ?? "",
            JSON.stringify(item.sources),
            item.url,
            JSON.stringify(item.engagement),
            Math.round(item.engagementTotal),
            item.momentum,
            item.velocityScore,
            item.score,
            item.publishedAt,
            new Date().toISOString(),
          )
          .run();
      }

      await d1
        .prepare(
          'UPDATE "TrendQuery" SET status = ?, sourceStatus = ?, resultCount = ?, error = NULL, updatedAt = ? WHERE id = ? AND ownerId = ?',
        )
        .bind("done", JSON.stringify(report.sourceStatus), report.items.length, new Date().toISOString(), queryId, ownerId)
        .run();

      return { queryId, itemCount: report.items.length };
    } catch (error) {
      await d1
        .prepare('UPDATE "TrendQuery" SET status = ?, error = ?, updatedAt = ? WHERE id = ? AND ownerId = ?')
        .bind("failed", error instanceof Error ? error.message : "热点研究失败", new Date().toISOString(), queryId, ownerId)
        .run()
        .catch(() => undefined);
      throw error;
    }
  }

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
  if (getCloudflareEnv()?.DB) {
    const rows = await d1All<TrendFeedD1Row>(
      `SELECT
        item.id,
        item.queryId,
        item.kind,
        item.rank,
        item.title,
        item.summary,
        item.whyHot,
        item.sources,
        item.url,
        item.engagement,
        item.engagementTotal,
        item.momentum,
        item.velocityScore,
        item.score,
        item.publishedAt,
        item.createdAt,
        query.mode AS queryMode,
        query.topic AS queryTopic,
        query.status AS queryStatus,
        query.createdAt AS queryCreatedAt
      FROM "TrendFeedItem" item
      LEFT JOIN "TrendQuery" query ON query.id = item.queryId
      WHERE item.ownerId = ?
      ORDER BY query.createdAt DESC, item.rank ASC
      LIMIT ?`,
      ownerId,
      limit,
    );
    return interleaveBySource(rows.map(mapTrendFeedD1Row));
  }

  const db = await getPrisma();
  const items = await db.trendFeedItem.findMany({
    where: { ownerId },
    // Keep the latest run first, but preserve rank order inside that run.
    orderBy: [{ query: { createdAt: "desc" } }, { rank: "asc" }],
    take: limit,
    include: { query: { select: { id: true, mode: true, topic: true, status: true, createdAt: true } } },
  });

  return interleaveBySource(items.map((item) => ({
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
  })));
}

export async function listTrendQueries(ownerId: string, limit = 20) {
  if (getCloudflareEnv()?.DB) {
    return d1All(
      'SELECT id, mode, topic, status, resultCount, error, createdAt FROM "TrendQuery" WHERE ownerId = ? ORDER BY createdAt DESC LIMIT ?',
      ownerId,
      limit,
    );
  }

  const db = await getPrisma();
  return db.trendQuery.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, mode: true, topic: true, status: true, resultCount: true, error: true, createdAt: true },
  });
}

export async function listTrendSubscriptions(ownerId: string) {
  if (getCloudflareEnv()?.DB) {
    return d1All(
      'SELECT id, ownerId, topic, mode, enabled, lastRunAt, createdAt FROM "TrendSubscription" WHERE ownerId = ? ORDER BY createdAt DESC',
      ownerId,
    );
  }

  const db = await getPrisma();
  return db.trendSubscription.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
  });
}

export async function createTrendSubscription(ownerId: string, topic: string, mode: TrendRunMode) {
  const d1 = getCloudflareEnv()?.DB;
  if (d1) {
    const existing = await d1First(
      'SELECT id, ownerId, topic, mode, enabled, lastRunAt, createdAt FROM "TrendSubscription" WHERE ownerId = ? AND topic = ? AND mode = ? LIMIT 1',
      ownerId,
      topic,
      mode,
    );
    if (existing) return existing;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await d1
      .prepare('INSERT INTO "TrendSubscription" (id, ownerId, topic, mode, enabled, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, ownerId, topic, mode, true, now)
      .run();
    return d1First(
      'SELECT id, ownerId, topic, mode, enabled, lastRunAt, createdAt FROM "TrendSubscription" WHERE id = ? AND ownerId = ? LIMIT 1',
      id,
      ownerId,
    );
  }

  const db = await getPrisma();
  const existing = await db.trendSubscription.findFirst({ where: { ownerId, topic, mode } });
  if (existing) return existing;
  return db.trendSubscription.create({ data: { ownerId, topic, mode } });
}

export async function deleteTrendSubscription(ownerId: string, id: string) {
  const d1 = getCloudflareEnv()?.DB;
  if (d1) {
    await d1.prepare('DELETE FROM "TrendSubscription" WHERE id = ? AND ownerId = ?').bind(id, ownerId).run();
    return;
  }

  const db = await getPrisma();
  await db.trendSubscription.deleteMany({ where: { id, ownerId } });
}

export async function refreshTrendSubscription(ownerId: string, id: string) {
  const d1 = getCloudflareEnv()?.DB;
  if (d1) {
    const subscription = await d1First<{ id: string; topic: string; mode: string }>(
      'SELECT id, topic, mode FROM "TrendSubscription" WHERE id = ? AND ownerId = ? LIMIT 1',
      id,
      ownerId,
    );
    if (!subscription) throw new Error("订阅不存在");

    const mode = subscription.mode === "topic" ? "discover" : subscription.mode as TrendRunMode;
    const result = await runTrendPipeline(ownerId, mode, subscription.topic);
    await d1
      .prepare('UPDATE "TrendSubscription" SET lastRunAt = ? WHERE id = ? AND ownerId = ?')
      .bind(new Date().toISOString(), id, ownerId)
      .run();
    return result;
  }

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
