// Object repository.

import { prisma } from "@/lib/db/client";
import { parseObject, serializeObject } from "@/lib/dsl/serializer";
import type { CanvasObject, ObjectContent, Position, ObjectStyle } from "@/lib/dsl/types";

export async function createObjectRecord(obj: CanvasObject): Promise<CanvasObject> {
  const data = serializeObject(obj);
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
  const row = await prisma.canvasObject.findUnique({ where: { id } });
  return row ? parseObject(row) : null;
}

export async function listObjectsByCanvas(canvasId: string): Promise<CanvasObject[]> {
  const rows = await prisma.canvasObject.findMany({ where: { canvasId } });
  return rows.map(parseObject);
}

export async function getObjectsByIds(ids: string[]): Promise<CanvasObject[]> {
  if (ids.length === 0) return [];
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
  const data: Record<string, unknown> = {};
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.content !== undefined) data.content = JSON.stringify(patch.content);
  if (patch.position !== undefined) data.position = JSON.stringify(patch.position);
  if (patch.style !== undefined) data.style = patch.style ? JSON.stringify(patch.style) : null;

  const row = await prisma.canvasObject.update({ where: { id }, data });
  return parseObject(row);
}

export async function deleteObject(id: string): Promise<void> {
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
