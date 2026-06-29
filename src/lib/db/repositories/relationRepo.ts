// Relation repository.

import { prisma } from "@/lib/db/client";
import { parseRelation, serializeRelation } from "@/lib/dsl/serializer";
import type { Relation, RelationType } from "@/lib/dsl/types";

export async function createRelationRecord(rel: Relation): Promise<Relation> {
  const data = serializeRelation(rel);
  const row = await prisma.relation.create({ data });
  return parseRelation(row);
}

export async function getRelationById(id: string): Promise<Relation | null> {
  const row = await prisma.relation.findUnique({ where: { id } });
  return row ? parseRelation(row) : null;
}

export async function listRelationsByCanvas(canvasId: string): Promise<Relation[]> {
  const rows = await prisma.relation.findMany({ where: { canvasId } });
  return rows.map(parseRelation);
}

export async function updateRelation(
  id: string,
  patch: { type?: RelationType; label?: string | null },
): Promise<Relation | null> {
  const row = await prisma.relation.update({
    where: { id },
    data: {
      ...(patch.type !== undefined ? { type: patch.type } : {}),
      ...(patch.label !== undefined ? { label: patch.label } : {}),
    },
  });
  return parseRelation(row);
}

export async function deleteRelation(id: string): Promise<void> {
  await prisma.relation.delete({ where: { id } });
}

/** Find relations touching any of the given object ids (one-hop). */
export async function findRelationsTouchingObjects(
  canvasId: string,
  objectIds: string[],
): Promise<Relation[]> {
  if (objectIds.length === 0) return [];
  // SQLite doesn't support array operations, so we load canvas relations and
  // filter in JS.
  const all = await listRelationsByCanvas(canvasId);
  const idSet = new Set(objectIds);
  return all.filter(
    (r) => idSet.has(r.from_object_id) || idSet.has(r.to_object_id),
  );
}

/** Bulk-create relations (used when an Output is inserted with suggested relations). */
export async function createRelationsBatch(relations: Relation[]): Promise<Relation[]> {
  if (relations.length === 0) return [];
  await prisma.relation.createMany({
    data: relations.map(serializeRelation),
  });
  return relations;
}
