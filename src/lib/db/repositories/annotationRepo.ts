// Annotation repository.

import { prisma } from "@/lib/db/client";
import { parseAnnotation, serializeAnnotation } from "@/lib/dsl/serializer";
import type { Annotation, AnnotationStatus, AnnotationTarget } from "@/lib/dsl/types";

export async function createAnnotationRecord(ann: Annotation): Promise<Annotation> {
  const data = serializeAnnotation(ann);
  const row = await prisma.annotation.create({ data });
  return parseAnnotation(row);
}

export async function getAnnotationById(id: string): Promise<Annotation | null> {
  const row = await prisma.annotation.findUnique({ where: { id } });
  return row ? parseAnnotation(row) : null;
}

export async function listAnnotationsByCanvas(canvasId: string): Promise<Annotation[]> {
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
  const data: Record<string, unknown> = {};
  if (patch.target !== undefined) data.target = JSON.stringify(patch.target);
  if (patch.intent !== undefined) data.intent = JSON.stringify(patch.intent);
  if (patch.status !== undefined) data.status = patch.status;
  if (patch.persistent !== undefined) data.persistent = patch.persistent;
  if (patch.resolvedByAgentRunId !== undefined) {
    data.resolvedByAgentRunId = patch.resolvedByAgentRunId;
  }

  const row = await prisma.annotation.update({ where: { id }, data });
  return parseAnnotation(row);
}

export async function deleteAnnotation(id: string): Promise<void> {
  await prisma.annotation.delete({ where: { id } });
}

// ────────────────────────────────────────────────────────────────
// Query helpers used by Context Builder
// ────────────────────────────────────────────────────────────────

/** Persistent (constraint) annotations for a canvas — always injected into agent context. */
export async function findPersistentByCanvas(canvasId: string): Promise<Annotation[]> {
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
  const rows = await prisma.annotation.findMany({
    where: { id: { in: annotationIds } },
  });
  return rows.map(parseAnnotation);
}
