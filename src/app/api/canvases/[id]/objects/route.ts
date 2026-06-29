// POST /api/canvases/:id/objects — create an object on a canvas

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCanvasById } from "@/lib/db/repositories/canvasRepo";
import { createObjectRecord } from "@/lib/db/repositories/objectRepo";
import { createObject } from "@/lib/dsl/factory";
import { objectContentSchema, objectStyleSchema, positionSchema } from "@/lib/dsl/schemas";
import { OBJECT_TYPES } from "@/lib/dsl/constants";
import { handler, parseBody, notFound } from "@/lib/api/response";

const createSchema = z.object({
  id: z.string().optional(), // allow client-specified id (for tldraw sync)
  type: z.enum(OBJECT_TYPES),
  title: z.string().min(1).max(200),
  content: objectContentSchema,
  position: positionSchema,
  style: objectStyleSchema.optional(),
  metadata: z.object({ created_by: z.string().optional() }).passthrough().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { id: canvasId } = await ctx.params;
    const existing = await getCanvasById(canvasId);
    if (!existing) throw notFound("Canvas");
    const body = await parseBody(req, createSchema);
    const obj = createObject({
      canvasId,
      type: body.type,
      title: body.title,
      content: body.content,
      position: body.position,
      style: body.style,
      metadata: body.metadata as never,
      ...(body.id ? { id: body.id } : {}),
    });
    const created = await createObjectRecord(obj);
    return NextResponse.json({ ok: true, data: created });
  });
}
