// Object repository.

import { getCloudflareEnv } from "@/lib/cloudflare/env";
import { parseObject, serializeObject } from "@/lib/dsl/serializer";
import type { CanvasObject, ObjectContent, Position, ObjectStyle } from "@/lib/dsl/types";

type PrismaClient = typeof import("@/lib/db/client")["prisma"];

async function getPrisma(): Promise<PrismaClient> {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function toDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  return value ? new Date(value) : new Date();
}

function mapObjectRow(row: any): CanvasObject {
  return parseObject({
    ...row,
    createdAt: toDate(row.createdAt),
    updatedAt: toDate(row.updatedAt),
  });
}

async function d1First<T>(sql: string, ...bindings: unknown[]): Promise<T | null> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return null;
  return db.prepare(sql).bind(...bindings).first<T>();
}

async function d1All<T>(sql: string, ...bindings: unknown[]): Promise<T[]> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return [];
  const { results } = await db.prepare(sql).bind(...bindings).all<T>();
  return results ?? [];
}

export async function createObjectRecord(obj: CanvasObject): Promise<CanvasObject> {
  const data = serializeObject(obj);
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const now = new Date().toISOString();
    await db
      .prepare(
        'INSERT OR IGNORE INTO "CanvasObject" (id, canvasId, type, title, content, position, style, metadata, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        data.id,
        data.canvasId,
        data.type,
        data.title,
        data.content,
        data.position,
        data.style,
        data.metadata,
        now,
      )
      .run();
    const row = await getObjectById(obj.id);
    if (row) return row;
  }

  const prisma = await getPrisma();
  try {
    const row = await prisma.canvasObject.create({ data });
    return parseObject(row);
  } catch (err) {
    // If id already exists (race condition from duplicate tldraw sync events),
    // fetch and return the existing record instead of erroring.
    if (err && typeof err === "object" && "code" in err && err.code === "P2002") {
      const existing = await prisma.canvasObject.findUnique({ where: { id: obj.id } });
      if (existing) return parseObject(existing);
    }
    throw err;
  }
}

export async function getObjectById(id: string): Promise<CanvasObject | null> {
  if (getCloudflareEnv()?.DB) {
    const row = await d1First<any>('SELECT * FROM "CanvasObject" WHERE id = ? LIMIT 1', id);
    return row ? mapObjectRow(row) : null;
  }

  const prisma = await getPrisma();
  const row = await prisma.canvasObject.findUnique({ where: { id } });
  return row ? parseObject(row) : null;
}

export async function listObjectsByCanvas(canvasId: string): Promise<CanvasObject[]> {
  if (getCloudflareEnv()?.DB) {
    const rows = await d1All<any>('SELECT * FROM "CanvasObject" WHERE canvasId = ? ORDER BY createdAt ASC', canvasId);
    return rows.map(mapObjectRow);
  }

  const prisma = await getPrisma();
  const rows = await prisma.canvasObject.findMany({ where: { canvasId } });
  return rows.map(parseObject);
}

export async function getObjectsByIds(ids: string[]): Promise<CanvasObject[]> {
  if (ids.length === 0) return [];
  if (getCloudflareEnv()?.DB) {
    const objects = await Promise.all(ids.map((id) => getObjectById(id)));
    return objects.filter((obj): obj is CanvasObject => obj !== null);
  }

  const prisma = await getPrisma();
  const rows = await prisma.canvasObject.findMany({ where: { id: { in: ids } } });
  return rows.map(parseObject);
}

export async function updateObject(
  id: string,
  patch: {
    title?: string;
    content?: ObjectContent;
    position?: Position;
    style?: ObjectStyle | null;
  },
): Promise<CanvasObject | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const existing = await getObjectById(id);
    if (!existing) return null;
    await db
      .prepare(
        'UPDATE "CanvasObject" SET title = ?, content = ?, position = ?, style = ?, updatedAt = ? WHERE id = ?',
      )
      .bind(
        patch.title ?? existing.title,
        patch.content !== undefined ? JSON.stringify(patch.content) : JSON.stringify(existing.content),
        patch.position !== undefined ? JSON.stringify(patch.position) : JSON.stringify(existing.position),
        patch.style !== undefined
          ? patch.style
            ? JSON.stringify(patch.style)
            : null
          : existing.style
            ? JSON.stringify(existing.style)
            : null,
        new Date().toISOString(),
        id,
      )
      .run();
    return getObjectById(id);
  }

  const data: Record<string, unknown> = {};
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.content !== undefined) data.content = JSON.stringify(patch.content);
  if (patch.position !== undefined) data.position = JSON.stringify(patch.position);
  if (patch.style !== undefined) data.style = patch.style ? JSON.stringify(patch.style) : null;

  const prisma = await getPrisma();
  const row = await prisma.canvasObject.update({ where: { id }, data });
  return parseObject(row);
}

export async function deleteObject(id: string): Promise<void> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db.prepare('DELETE FROM "CanvasObject" WHERE id = ?').bind(id).run();
    return;
  }

  const prisma = await getPrisma();
  await prisma.canvasObject.delete({ where: { id } });
}

/** Find objects that are members of any region containing any of the given object ids. */
export async function findObjectsInRegionsContaining(
  canvasId: string,
  objectIds: string[],
): Promise<CanvasObject[]> {
  if (objectIds.length === 0) return [];
  // Load all regions for the canvas and resolve membership in JS.
  // SQLite has no JSON containment query; acceptable for MVP scale.
  const prisma = await getPrisma();
  const regions = await prisma.region.findMany({
    where: { canvasId },
    select: { memberObjectIds: true },
  });
  const targetObjectIds = new Set(objectIds);
  const expandedObjectIds = new Set<string>();
  for (const r of regions) {
    const memberIds: string[] = JSON.parse(r.memberObjectIds);
    if (memberIds.some((oid) => targetObjectIds.has(oid))) {
      for (const oid of memberIds) expandedObjectIds.add(oid);
    }
  }
  if (expandedObjectIds.size === 0) return [];
  return getObjectsByIds([...expandedObjectIds]);
}
