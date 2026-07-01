// Relation repository.

import { getCloudflareEnv } from "@/lib/cloudflare/env";
import { parseRelation, serializeRelation } from "@/lib/dsl/serializer";
import type { Relation, RelationType } from "@/lib/dsl/types";

type PrismaClient = typeof import("@/lib/db/client")["prisma"];

async function getPrisma(): Promise<PrismaClient> {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function toDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  return value ? new Date(value) : new Date();
}

function mapRelationRow(row: any): Relation {
  return parseRelation({ ...row, createdAt: toDate(row.createdAt) });
}

export async function createRelationRecord(rel: Relation): Promise<Relation> {
  const data = serializeRelation(rel);
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db
      .prepare(
        'INSERT INTO "Relation" (id, canvasId, fromObjectId, toObjectId, type, label, metadata) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(data.id, data.canvasId, data.fromObjectId, data.toObjectId, data.type, data.label, data.metadata)
      .run();
    const created = await getRelationById(rel.id);
    if (created) return created;
  }

  const prisma = await getPrisma();
  const row = await prisma.relation.create({ data });
  return parseRelation(row);
}

export async function getRelationById(id: string): Promise<Relation | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const row = await db.prepare('SELECT * FROM "Relation" WHERE id = ? LIMIT 1').bind(id).first<any>();
    return row ? mapRelationRow(row) : null;
  }

  const prisma = await getPrisma();
  const row = await prisma.relation.findUnique({ where: { id } });
  return row ? parseRelation(row) : null;
}

export async function listRelationsByCanvas(canvasId: string): Promise<Relation[]> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const { results } = await db.prepare('SELECT * FROM "Relation" WHERE canvasId = ? ORDER BY createdAt ASC').bind(canvasId).all<any>();
    return (results ?? []).map(mapRelationRow);
  }

  const prisma = await getPrisma();
  const rows = await prisma.relation.findMany({ where: { canvasId } });
  return rows.map(parseRelation);
}

export async function updateRelation(
  id: string,
  patch: { type?: RelationType; label?: string | null },
): Promise<Relation | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const existing = await getRelationById(id);
    if (!existing) return null;
    await db
      .prepare('UPDATE "Relation" SET type = ?, label = ? WHERE id = ?')
      .bind(patch.type ?? existing.type, patch.label !== undefined ? patch.label : existing.label ?? null, id)
      .run();
    return getRelationById(id);
  }

  const prisma = await getPrisma();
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
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db.prepare('DELETE FROM "Relation" WHERE id = ?').bind(id).run();
    return;
  }

  const prisma = await getPrisma();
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
  const db = getCloudflareEnv()?.DB;
  if (db) {
    for (const relation of relations) {
      await createRelationRecord(relation);
    }
    return relations;
  }

  const prisma = await getPrisma();
  await prisma.relation.createMany({
    data: relations.map(serializeRelation),
  });
  return relations;
}
