// POST /api/canvases/:id/regions — create a region

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCanvasById } from "@/lib/db/repositories/canvasRepo";
import { createRegionRecord } from "@/lib/db/repositories/regionRepo";
import { createRegion } from "@/lib/dsl/factory";
import { positionSchema, regionStyleSchema } from "@/lib/dsl/schemas";
import { REGION_STATUSES } from "@/lib/dsl/constants";
import type { RegionMetadata } from "@/lib/dsl/types";
import { handler, parseBody, notFound } from "@/lib/api/response";

const createSchema = z.object({
  title: z.string().min(1).max(200),
  position: positionSchema,
  memberObjectIds: z.array(z.string()).optional(),
  memberRegionIds: z.array(z.string()).optional(),
  style: regionStyleSchema.optional(),
  metadata: z
    .object({ status: z.enum(REGION_STATUSES).optional() })
    .passthrough()
    .optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { id: canvasId } = await ctx.params;
    const existing = await getCanvasById(canvasId);
    if (!existing) throw notFound("Canvas");
    const body = await parseBody(req, createSchema);
    const region = createRegion({
      canvasId,
      title: body.title,
      position: body.position,
      memberObjectIds: body.memberObjectIds,
      memberRegionIds: body.memberRegionIds,
      style: body.style,
      metadata: body.metadata as RegionMetadata | undefined,
    });
    const created = await createRegionRecord(region);
    return NextResponse.json({ ok: true, data: created });
  });
}
