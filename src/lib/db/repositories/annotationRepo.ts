// Annotation repository.

import { getCloudflareEnv } from "@/lib/cloudflare/env";
import { parseAnnotation, serializeAnnotation } from "@/lib/dsl/serializer";
import type { Annotation, AnnotationStatus, AnnotationTarget } from "@/lib/dsl/types";

type PrismaClient = typeof import("@/lib/db/client")["prisma"];

async function getPrisma(): Promise<PrismaClient> {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function toDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  return value ? new Date(value) : new Date();
}

function mapAnnotationRow(row: any): Annotation {
  return parseAnnotation({
    ...row,
    persistent: Boolean(row.persistent),
    createdAt: toDate(row.createdAt),
    updatedAt: toDate(row.updatedAt),
  });
}

export async function createAnnotationRecord(ann: Annotation): Promise<Annotation> {
  const data = serializeAnnotation(ann);
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db
      .prepare(
        'INSERT INTO "Annotation" (id, canvasId, target, intent, status, persistent, createdBy, resolvedByAgentRunId, metadata, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        data.id,
        data.canvasId,
        data.target,
        data.intent,
        data.status,
        data.persistent ? 1 : 0,
        data.createdBy,
        data.resolvedByAgentRunId,
        data.metadata,
        new Date().toISOString(),
      )
      .run();
    const created = await getAnnotationById(ann.id);
    if (created) return created;
  }

  const prisma = await getPrisma();
  const row = await prisma.annotation.create({ data });
  return parseAnnotation(row);
}

export async function getAnnotationById(id: string): Promise<Annotation | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const row = await db.prepare('SELECT * FROM "Annotation" WHERE id = ? LIMIT 1').bind(id).first<any>();
    return row ? mapAnnotationRow(row) : null;
  }

  const prisma = await getPrisma();
  const row = await prisma.annotation.findUnique({ where: { id } });
  return row ? parseAnnotation(row) : null;
}

export async function listAnnotationsByCanvas(canvasId: string): Promise<Annotation[]> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const { results } = await db
      .prepare('SELECT * FROM "Annotation" WHERE canvasId = ? ORDER BY createdAt DESC')
      .bind(canvasId)
      .all<any>();
    return (results ?? []).map(mapAnnotationRow);
  }

  const prisma = await getPrisma();
  const rows = await prisma.annotation.findMany({
    where: { canvasId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(parseAnnotation);
}

export async function updateAnnotation(
  id: string,
  patch: {
    target?: AnnotationTarget;
    intent?: Annotation["intent"];
    status?: AnnotationStatus;
    persistent?: boolean;
    resolvedByAgentRunId?: string | null;
  },
): Promise<Annotation | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const existing = await getAnnotationById(id);
    if (!existing) return null;
    await db
      .prepare(
        'UPDATE "Annotation" SET target = ?, intent = ?, status = ?, persistent = ?, resolvedByAgentRunId = ?, updatedAt = ? WHERE id = ?',
      )
      .bind(
        patch.target !== undefined ? JSON.stringify(patch.target) : JSON.stringify(existing.target),
        patch.intent !== undefined ? JSON.stringify(patch.intent) : JSON.stringify(existing.intent),
        patch.status ?? existing.status,
        patch.persistent !== undefined ? (patch.persistent ? 1 : 0) : existing.persistent ? 1 : 0,
        patch.resolvedByAgentRunId !== undefined ? patch.resolvedByAgentRunId : existing.resolved_by_agent_run_id ?? null,
        new Date().toISOString(),
        id,
      )
      .run();
    return getAnnotationById(id);
  }

  const data: Record<string, unknown> = {};
  if (patch.target !== undefined) data.target = JSON.stringify(patch.target);
  if (patch.intent !== undefined) data.intent = JSON.stringify(patch.intent);
  if (patch.status !== undefined) data.status = patch.status;
  if (patch.persistent !== undefined) data.persistent = patch.persistent;
  if (patch.resolvedByAgentRunId !== undefined) {
    data.resolvedByAgentRunId = patch.resolvedByAgentRunId;
  }

  const prisma = await getPrisma();
  const row = await prisma.annotation.update({ where: { id }, data });
  return parseAnnotation(row);
}

export async function deleteAnnotation(id: string): Promise<void> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db.prepare('DELETE FROM "Annotation" WHERE id = ?').bind(id).run();
    return;
  }

  const prisma = await getPrisma();
  await prisma.annotation.delete({ where: { id } });
}

// ────────────────────────────────────────────────────────────────
// Query helpers used by Context Builder
// ────────────────────────────────────────────────────────────────

/** Persistent (constraint) annotations for a canvas — always injected into agent context. */
export async function findPersistentByCanvas(canvasId: string): Promise<Annotation[]> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const { results } = await db
      .prepare('SELECT * FROM "Annotation" WHERE canvasId = ? AND persistent = 1 ORDER BY createdAt ASC')
      .bind(canvasId)
      .all<any>();
    return (results ?? []).map(mapAnnotationRow);
  }

  const prisma = await getPrisma();
  const rows = await prisma.annotation.findMany({
    where: { canvasId, persistent: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(parseAnnotation);
}

/** Active annotations targeting any of the given objects/regions. */
export async function findActiveByTargets(
  canvasId: string,
  objectIds: string[],
  regionIds: string[],
): Promise<Annotation[]> {
  const all = await listAnnotationsByCanvas(canvasId);
  const objSet = new Set(objectIds);
  const regSet = new Set(regionIds);
  const activeStatuses: AnnotationStatus[] = ["pending", "running"];
  return all.filter((a) => {
    if (!activeStatuses.includes(a.status)) return false;
    if (a.target.scope === "object" && a.target.ids.some((id) => objSet.has(id))) return true;
    if (a.target.scope === "region" && a.target.ids.some((id) => regSet.has(id))) return true;
    if (a.target.scope === "selection" && a.target.ids.some((id) => objSet.has(id))) return true;
    return false;
  });
}

/** Resolve all annotations targeting any entity in a snapshot. */
export async function findAnnotationsForSnapshot(canvasId: string, annotationIds: string[]): Promise<Annotation[]> {
  if (annotationIds.length === 0) return [];
  if (getCloudflareEnv()?.DB) {
    const annotations = await Promise.all(annotationIds.map((id) => getAnnotationById(id)));
    return annotations.filter((annotation): annotation is Annotation => annotation?.canvas_id === canvasId);
  }

  const prisma = await getPrisma();
  const rows = await prisma.annotation.findMany({
    where: { id: { in: annotationIds } },
  });
  return rows.map(parseAnnotation);
}
