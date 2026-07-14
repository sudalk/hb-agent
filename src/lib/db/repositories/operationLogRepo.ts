import { getCloudflareEnv } from "@/lib/cloudflare/env";

export type OperationStatus = "success" | "failed";
export type OperationPeriod = "24h" | "7d" | "30d";

export interface OperationLogInput {
  userId?: string | null;
  category: string;
  action: string;
  resourceType?: string | null;
  resourceId?: string | null;
  status: OperationStatus;
  durationMs?: number | null;
  model?: string | null;
  intent?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  metadata?: Record<string, unknown>;
}

export interface OperationLogRecord {
  id: string;
  userId: string | null;
  userEmail: string | null;
  category: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  status: OperationStatus;
  durationMs: number | null;
  model: string | null;
  intent: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface OperationDashboard {
  summary: {
    total: number;
    succeeded: number;
    failed: number;
    successRate: number;
    avgDurationMs: number;
    activeUsers: number;
    textTurns: number;
    imageTurns: number;
  };
  trend: Array<{ date: string; total: number; failed: number }>;
  stages: Array<{ action: string; total: number; failed: number; avgDurationMs: number }>;
  errors: Array<{ code: string; count: number }>;
  logs: OperationLogRecord[];
}

interface OperationQuery {
  period: OperationPeriod;
  status?: OperationStatus;
  category?: string;
  limit?: number;
}

interface D1OperationRow {
  id: string;
  userId: string | null;
  userEmail: string | null;
  category: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  status: string;
  durationMs: number | null;
  model: string | null;
  intent: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  metadata: string;
  createdAt: string;
}

function periodStart(period: OperationPeriod): Date {
  const hours = period === "24h" ? 24 : period === "7d" ? 24 * 7 : 24 * 30;
  return new Date(Date.now() - hours * 60 * 60 * 1000);
}

function safeJsonObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function normalizedDuration(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.round(value));
}

function cleanOptional(value: string | null | undefined, max = 180): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function toRecord(row: D1OperationRow): OperationLogRecord {
  return {
    ...row,
    status: row.status === "failed" ? "failed" : "success",
    metadata: safeJsonObject(row.metadata),
  };
}

async function getPrisma() {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

export async function recordOperation(input: OperationLogInput): Promise<void> {
  const id = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const durationMs = normalizedDuration(input.durationMs);
  const errorCode = cleanOptional(input.errorCode, 80);
  const errorMessage = cleanOptional(input.errorMessage, 240);
  const metadata = JSON.stringify(input.metadata ?? {});
  const db = getCloudflareEnv()?.DB;

  if (db) {
    await db.prepare(
      `INSERT INTO "OperationLog"
       (id, userId, category, action, resourceType, resourceId, status, durationMs, model, intent, errorCode, errorMessage, metadata, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      input.userId ?? null,
      input.category,
      input.action,
      input.resourceType ?? null,
      input.resourceId ?? null,
      input.status,
      durationMs,
      cleanOptional(input.model, 100),
      cleanOptional(input.intent, 40),
      errorCode,
      errorMessage,
      metadata,
      timestamp,
    ).run();
    console.log(JSON.stringify({ event: "operation", category: input.category, action: input.action, status: input.status, durationMs }));
    return;
  }

  const prisma = await getPrisma();
  await prisma.operationLog.create({
    data: {
      id,
      userId: input.userId ?? null,
      category: input.category,
      action: input.action,
      resourceType: input.resourceType ?? null,
      resourceId: input.resourceId ?? null,
      status: input.status,
      durationMs,
      model: cleanOptional(input.model, 100),
      intent: cleanOptional(input.intent, 40),
      errorCode,
      errorMessage,
      metadata,
      createdAt: new Date(timestamp),
    },
  });
}

function buildD1Where(query: OperationQuery): { sql: string; bindings: unknown[] } {
  const clauses = ['l."createdAt" >= ?'];
  const bindings: unknown[] = [periodStart(query.period).toISOString()];
  if (query.status) {
    clauses.push('l."status" = ?');
    bindings.push(query.status);
  }
  if (query.category) {
    clauses.push('l."category" = ?');
    bindings.push(query.category);
  }
  return { sql: clauses.join(" AND "), bindings };
}

export async function getOperationDashboard(query: OperationQuery): Promise<OperationDashboard> {
  const db = getCloudflareEnv()?.DB;
  const limit = Math.min(200, Math.max(20, query.limit ?? 80));
  if (db) {
    const where = buildD1Where(query);
    const summaryStmt = db.prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN l.status = 'success' THEN 1 ELSE 0 END) AS succeeded,
              SUM(CASE WHEN l.status = 'failed' THEN 1 ELSE 0 END) AS failed,
              COALESCE(AVG(l.durationMs), 0) AS avgDurationMs,
              COUNT(DISTINCT l.userId) AS activeUsers,
              SUM(CASE WHEN l.action = 'turn.complete' AND l.intent = 'text' THEN 1 ELSE 0 END) AS textTurns,
              SUM(CASE WHEN l.action = 'turn.complete' AND l.intent = 'draw' THEN 1 ELSE 0 END) AS imageTurns
       FROM "OperationLog" l WHERE ${where.sql}`,
    ).bind(...where.bindings);
    const trendStmt = db.prepare(
      `SELECT substr(l.createdAt, 1, 10) AS date, COUNT(*) AS total,
              SUM(CASE WHEN l.status = 'failed' THEN 1 ELSE 0 END) AS failed
       FROM "OperationLog" l WHERE ${where.sql}
       GROUP BY substr(l.createdAt, 1, 10) ORDER BY date ASC`,
    ).bind(...where.bindings);
    const stagesStmt = db.prepare(
      `SELECT l.action AS action, COUNT(*) AS total,
              SUM(CASE WHEN l.status = 'failed' THEN 1 ELSE 0 END) AS failed,
              COALESCE(AVG(l.durationMs), 0) AS avgDurationMs
       FROM "OperationLog" l WHERE ${where.sql}
       GROUP BY l.action ORDER BY total DESC LIMIT 12`,
    ).bind(...where.bindings);
    const errorsStmt = db.prepare(
      `SELECT COALESCE(l.errorCode, 'unknown') AS code, COUNT(*) AS count
       FROM "OperationLog" l WHERE ${where.sql} AND l.status = 'failed'
       GROUP BY COALESCE(l.errorCode, 'unknown') ORDER BY count DESC LIMIT 6`,
    ).bind(...where.bindings);
    const logsStmt = db.prepare(
      `SELECT l.*, u.name AS userEmail
       FROM "OperationLog" l LEFT JOIN "User" u ON u.id = l.userId
       WHERE ${where.sql} ORDER BY l.createdAt DESC LIMIT ?`,
    ).bind(...where.bindings, limit);

    const [summary, trend, stages, errors, logs] = await db.batch([
      summaryStmt,
      trendStmt,
      stagesStmt,
      errorsStmt,
      logsStmt,
    ]);
    const summaryRow = (summary.results?.[0] ?? {}) as Record<string, number | null>;
    const total = Number(summaryRow.total ?? 0);
    const succeeded = Number(summaryRow.succeeded ?? 0);
    return {
      summary: {
        total,
        succeeded,
        failed: Number(summaryRow.failed ?? 0),
        successRate: total ? Math.round((succeeded / total) * 1000) / 10 : 100,
        avgDurationMs: Math.round(Number(summaryRow.avgDurationMs ?? 0)),
        activeUsers: Number(summaryRow.activeUsers ?? 0),
        textTurns: Number(summaryRow.textTurns ?? 0),
        imageTurns: Number(summaryRow.imageTurns ?? 0),
      },
      trend: (trend.results ?? []).map((row) => {
        const item = row as Record<string, string | number>;
        return { date: String(item.date), total: Number(item.total), failed: Number(item.failed) };
      }),
      stages: (stages.results ?? []).map((row) => {
        const item = row as Record<string, string | number>;
        return {
          action: String(item.action),
          total: Number(item.total),
          failed: Number(item.failed),
          avgDurationMs: Math.round(Number(item.avgDurationMs)),
        };
      }),
      errors: (errors.results ?? []).map((row) => {
        const item = row as Record<string, string | number>;
        return { code: String(item.code), count: Number(item.count) };
      }),
      logs: (logs.results ?? []).map((row) => toRecord(row as D1OperationRow)),
    };
  }

  const prisma = await getPrisma();
  const where = {
    createdAt: { gte: periodStart(query.period) },
    ...(query.status ? { status: query.status } : {}),
    ...(query.category ? { category: query.category } : {}),
  };
  const [all, recent] = await Promise.all([
    prisma.operationLog.findMany({ where, select: { action: true, status: true, durationMs: true, userId: true, intent: true, errorCode: true, createdAt: true } }),
    prisma.operationLog.findMany({ where, include: { user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: limit }),
  ]);
  const succeeded = all.filter((item) => item.status === "success").length;
  const durations = all.flatMap((item) => item.durationMs === null ? [] : [item.durationMs]);
  const trendMap = new Map<string, { total: number; failed: number }>();
  const stageMap = new Map<string, { total: number; failed: number; duration: number; timed: number }>();
  const errorMap = new Map<string, number>();
  for (const item of all) {
    const date = item.createdAt.toISOString().slice(0, 10);
    const day = trendMap.get(date) ?? { total: 0, failed: 0 };
    day.total += 1;
    if (item.status === "failed") day.failed += 1;
    trendMap.set(date, day);
    const stage = stageMap.get(item.action) ?? { total: 0, failed: 0, duration: 0, timed: 0 };
    stage.total += 1;
    if (item.status === "failed") stage.failed += 1;
    if (item.durationMs !== null) {
      stage.duration += item.durationMs;
      stage.timed += 1;
    }
    stageMap.set(item.action, stage);
    if (item.status === "failed") {
      const code = item.errorCode || "unknown";
      errorMap.set(code, (errorMap.get(code) ?? 0) + 1);
    }
  }
  return {
    summary: {
      total: all.length,
      succeeded,
      failed: all.length - succeeded,
      successRate: all.length ? Math.round((succeeded / all.length) * 1000) / 10 : 100,
      avgDurationMs: durations.length ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length) : 0,
      activeUsers: new Set(all.flatMap((item) => item.userId ? [item.userId] : [])).size,
      textTurns: all.filter((item) => item.action === "turn.complete" && item.intent === "text").length,
      imageTurns: all.filter((item) => item.action === "turn.complete" && item.intent === "draw").length,
    },
    trend: Array.from(trendMap, ([date, value]) => ({ date, ...value })).sort((a, b) => a.date.localeCompare(b.date)),
    stages: Array.from(stageMap, ([action, value]) => ({
      action,
      total: value.total,
      failed: value.failed,
      avgDurationMs: value.timed ? Math.round(value.duration / value.timed) : 0,
    })).sort((a, b) => b.total - a.total).slice(0, 12),
    errors: Array.from(errorMap, ([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count).slice(0, 6),
    logs: recent.map((row) => ({
      id: row.id,
      userId: row.userId,
      userEmail: row.user?.name ?? null,
      category: row.category,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      status: row.status === "failed" ? "failed" : "success",
      durationMs: row.durationMs,
      model: row.model,
      intent: row.intent,
      errorCode: row.errorCode,
      errorMessage: row.errorMessage,
      metadata: safeJsonObject(row.metadata),
      createdAt: row.createdAt.toISOString(),
    })),
  };
}
