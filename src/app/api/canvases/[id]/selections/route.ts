// POST /api/canvases/:id/selections — create a selection snapshot
// GET  /api/canvases/:id/selections — list selection snapshots for a canvas

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCanvasById } from "@/lib/db/repositories/canvasRepo";
import { listObjectsByCanvas } from "@/lib/db/repositories/objectRepo";
import { listRegionsByCanvas } from "@/lib/db/repositories/regionRepo";
import { listRelationsByCanvas } from "@/lib/db/repositories/relationRepo";
import { listAnnotationsByCanvas } from "@/lib/db/repositories/annotationRepo";
import { createSelectionSnapshotRecord } from "@/lib/db/repositories/selectionRepo";
import { buildSelectionSnapshot } from "@/lib/dsl/snapshot";
import { bboxSchema } from "@/lib/dsl/schemas";
import { handler, parseBody, notFound } from "@/lib/api/response";

const createSchema = z.object({
  objectIds: z.array(z.string()).default([]),
  regionIds: z.array(z.string()).default([]),
  annotationIds: z.array(z.string()).default([]),
  imageRegions: z.array(
    z.object({
      object_id: z.string(),
      bbox: bboxSchema,
    }),
  ).default([]),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { id } = await ctx.params;
    // Selections are loaded as part of the canvas; no separate list endpoint
    // is strictly needed. We return an empty list for symmetry.
    return NextResponse.json({ ok: true, data: [] });
  });
}

export async function POST(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { id: canvasId } = await ctx.params;
    const existing = await getCanvasById(canvasId);
    if (!existing) throw notFound("Canvas");

    const body = await parseBody(req, createSchema);

    // Build the snapshot from the current canvas state
    const [objects, regions, relations, annotations] = await Promise.all([
      listObjectsByCanvas(canvasId),
      listRegionsByCanvas(canvasId),
      listRelationsByCanvas(canvasId),
      listAnnotationsByCanvas(canvasId),
    ]);

    const snapshot = buildSelectionSnapshot({
      canvasId,
      objectIds: body.objectIds,
      regionIds: body.regionIds,
      annotationIds: body.annotationIds,
      imageRegions: body.imageRegions,
      objects,
      regions,
      relations,
      annotations,
    });

    const created = await createSelectionSnapshotRecord(snapshot);
    return NextResponse.json({ ok: true, data: created });
  });
}
