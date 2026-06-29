// POST /api/canvases/:id/relations — create a relation

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCanvasById } from "@/lib/db/repositories/canvasRepo";
import { createRelationRecord } from "@/lib/db/repositories/relationRepo";
import { createRelation } from "@/lib/dsl/factory";
import { RELATION_TYPES } from "@/lib/dsl/constants";
import { handler, parseBody, notFound } from "@/lib/api/response";

const createSchema = z.object({
  fromObjectId: z.string(),
  toObjectId: z.string(),
  type: z.enum(RELATION_TYPES),
  label: z.string().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { id: canvasId } = await ctx.params;
    const existing = await getCanvasById(canvasId);
    if (!existing) throw notFound("Canvas");
    const body = await parseBody(req, createSchema);
    if (body.fromObjectId === body.toObjectId) {
      throw new (await import("@/lib/api/response")).ApiError(
        "bad_request",
        "from and to must be different",
        400,
      );
    }
    const relation = createRelation({
      canvasId,
      fromObjectId: body.fromObjectId,
      toObjectId: body.toObjectId,
      type: body.type,
      label: body.label,
    });
    const created = await createRelationRecord(relation);
    return NextResponse.json({ ok: true, data: created });
  });
}
