// GET    /api/regions/:regionId — get a region
// PATCH  /api/regions/:regionId — update a region (title/position/style/metadata/members)
// DELETE /api/regions/:regionId — delete a region

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  deleteRegion,
  getRegionById,
  updateRegion,
} from "@/lib/db/repositories/regionRepo";
import { positionSchema, regionStyleSchema } from "@/lib/dsl/schemas";
import { REGION_STATUSES } from "@/lib/dsl/constants";
import type { RegionMetadata } from "@/lib/dsl/types";
import { handler, parseBody, notFound } from "@/lib/api/response";

const patchSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  position: positionSchema.optional(),
  style: regionStyleSchema.nullable().optional(),
  metadata: z
    .object({ status: z.enum(REGION_STATUSES).optional() })
    .passthrough()
    .optional(),
  memberObjectIds: z.array(z.string()).optional(),
  memberRegionIds: z.array(z.string()).optional(),
});

type Params = { params: Promise<{ regionId: string }> };

export async function GET(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { regionId } = await ctx.params;
    const region = await getRegionById(regionId);
    if (!region) throw notFound("Region");
    return NextResponse.json({ ok: true, data: region });
  });
}

export async function PATCH(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { regionId } = await ctx.params;
    const existing = await getRegionById(regionId);
    if (!existing) throw notFound("Region");
    const body = await parseBody(req, patchSchema);
    const updated = await updateRegion(regionId, {
      ...body,
      metadata: body.metadata as RegionMetadata | undefined,
    });
    return NextResponse.json({ ok: true, data: updated });
  });
}

export async function DELETE(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { regionId } = await ctx.params;
    const existing = await getRegionById(regionId);
    if (!existing) throw notFound("Region");
    await deleteRegion(regionId);
    return NextResponse.json({ ok: true, data: { id: regionId } });
  });
}
