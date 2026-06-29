// Region repository.

import { prisma } from "@/lib/db/client";
import { parseRegion, serializeRegion } from "@/lib/dsl/serializer";
import type { Position, Region, RegionMetadata, RegionStyle } from "@/lib/dsl/types";
import { nowIso } from "@/lib/utils/cn";

export async function createRegionRecord(region: Region): Promise<Region> {
  const data = serializeRegion(region);
  const row = await prisma.region.create({ data });
  return parseRegion(row);
}

export async function getRegionById(id: string): Promise<Region | null> {
  const row = await prisma.region.findUnique({ where: { id } });
  return row ? parseRegion(row) : null;
}

export async function listRegionsByCanvas(canvasId: string): Promise<Region[]> {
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
  const data: Record<string, unknown> = {};
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.position !== undefined) data.position = JSON.stringify(patch.position);
  if (patch.style !== undefined) data.style = patch.style ? JSON.stringify(patch.style) : null;
  if (patch.metadata !== undefined) data.metadata = JSON.stringify(patch.metadata);
  if (patch.memberObjectIds !== undefined) data.memberObjectIds = JSON.stringify(patch.memberObjectIds);
  if (patch.memberRegionIds !== undefined) data.memberRegionIds = JSON.stringify(patch.memberRegionIds);

  const row = await prisma.region.update({ where: { id }, data });
  return parseRegion(row);
}

export async function deleteRegion(id: string): Promise<void> {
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
