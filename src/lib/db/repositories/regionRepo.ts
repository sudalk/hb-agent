// Region repository.

import { getCloudflareEnv } from "@/lib/cloudflare/env";
import { parseRegion, serializeRegion } from "@/lib/dsl/serializer";
import type { Position, Region, RegionMetadata, RegionStyle } from "@/lib/dsl/types";

type PrismaClient = typeof import("@/lib/db/client")["prisma"];

async function getPrisma(): Promise<PrismaClient> {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function toDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  return value ? new Date(value) : new Date();
}

function mapRegionRow(row: any): Region {
  return parseRegion({ ...row, createdAt: toDate(row.createdAt), updatedAt: toDate(row.updatedAt) });
}

export async function createRegionRecord(region: Region): Promise<Region> {
  const data = serializeRegion(region);
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db
      .prepare(
        'INSERT INTO "Region" (id, canvasId, title, memberObjectIds, memberRegionIds, position, style, metadata, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        data.id,
        data.canvasId,
        data.title,
        data.memberObjectIds,
        data.memberRegionIds,
        data.position,
        data.style,
        data.metadata,
        new Date().toISOString(),
      )
      .run();
    const created = await getRegionById(region.id);
    if (created) return created;
  }

  const prisma = await getPrisma();
  const row = await prisma.region.create({ data });
  return parseRegion(row);
}

export async function getRegionById(id: string): Promise<Region | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const row = await db.prepare('SELECT * FROM "Region" WHERE id = ? LIMIT 1').bind(id).first<any>();
    return row ? mapRegionRow(row) : null;
  }

  const prisma = await getPrisma();
  const row = await prisma.region.findUnique({ where: { id } });
  return row ? parseRegion(row) : null;
}

export async function listRegionsByCanvas(canvasId: string): Promise<Region[]> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const { results } = await db.prepare('SELECT * FROM "Region" WHERE canvasId = ? ORDER BY createdAt ASC').bind(canvasId).all<any>();
    return (results ?? []).map(mapRegionRow);
  }

  const prisma = await getPrisma();
  const rows = await prisma.region.findMany({ where: { canvasId } });
  return rows.map(parseRegion);
}

export async function updateRegion(
  id: string,
  patch: {
    title?: string;
    position?: Position;
    style?: RegionStyle | null;
    metadata?: RegionMetadata;
    memberObjectIds?: string[];
    memberRegionIds?: string[];
  },
): Promise<Region | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const existing = await getRegionById(id);
    if (!existing) return null;
    await db
      .prepare(
        'UPDATE "Region" SET title = ?, position = ?, style = ?, metadata = ?, memberObjectIds = ?, memberRegionIds = ?, updatedAt = ? WHERE id = ?',
      )
      .bind(
        patch.title ?? existing.title,
        patch.position !== undefined ? JSON.stringify(patch.position) : JSON.stringify(existing.position),
        patch.style !== undefined
          ? patch.style
            ? JSON.stringify(patch.style)
            : null
          : existing.style
            ? JSON.stringify(existing.style)
            : null,
        patch.metadata !== undefined ? JSON.stringify(patch.metadata) : JSON.stringify(existing.metadata),
        patch.memberObjectIds !== undefined ? JSON.stringify(patch.memberObjectIds) : JSON.stringify(existing.member_object_ids),
        patch.memberRegionIds !== undefined ? JSON.stringify(patch.memberRegionIds) : JSON.stringify(existing.member_region_ids),
        new Date().toISOString(),
        id,
      )
      .run();
    return getRegionById(id);
  }

  const data: Record<string, unknown> = {};
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.position !== undefined) data.position = JSON.stringify(patch.position);
  if (patch.style !== undefined) data.style = patch.style ? JSON.stringify(patch.style) : null;
  if (patch.metadata !== undefined) data.metadata = JSON.stringify(patch.metadata);
  if (patch.memberObjectIds !== undefined) data.memberObjectIds = JSON.stringify(patch.memberObjectIds);
  if (patch.memberRegionIds !== undefined) data.memberRegionIds = JSON.stringify(patch.memberRegionIds);

  const prisma = await getPrisma();
  const row = await prisma.region.update({ where: { id }, data });
  return parseRegion(row);
}

export async function deleteRegion(id: string): Promise<void> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db.prepare('DELETE FROM "Region" WHERE id = ?').bind(id).run();
    return;
  }

  const prisma = await getPrisma();
  await prisma.region.delete({ where: { id } });
}

// ────────────────────────────────────────────────────────────────
// Member management (operates on the JSON arrays)
// ────────────────────────────────────────────────────────────────

export async function addRegionMembers(
  regionId: string,
  members: { objectIds?: string[]; regionIds?: string[] },
): Promise<Region | null> {
  const region = await getRegionById(regionId);
  if (!region) return null;
  const newObjIds = new Set([...region.member_object_ids, ...(members.objectIds ?? [])]);
  const newRegIds = new Set([...region.member_region_ids, ...(members.regionIds ?? [])]);
  return updateRegion(regionId, {
    memberObjectIds: [...newObjIds],
    memberRegionIds: [...newRegIds],
  });
}

export async function removeRegionMembers(
  regionId: string,
  members: { objectIds?: string[]; regionIds?: string[] },
): Promise<Region | null> {
  const region = await getRegionById(regionId);
  if (!region) return null;
  const removeObj = new Set(members.objectIds ?? []);
  const removeReg = new Set(members.regionIds ?? []);
  return updateRegion(regionId, {
    memberObjectIds: region.member_object_ids.filter((id) => !removeObj.has(id)),
    memberRegionIds: region.member_region_ids.filter((id) => !removeReg.has(id)),
  });
}

/** Find regions that contain any of the given object ids. */
export async function findRegionsContainingAny(
  canvasId: string,
  objectIds: string[],
): Promise<Region[]> {
  if (objectIds.length === 0) return [];
  const regions = await listRegionsByCanvas(canvasId);
  const target = new Set(objectIds);
  return regions.filter((r) => r.member_object_ids.some((oid) => target.has(oid)));
}
