// PATCH  /api/relations/:relationId — update type / label
// DELETE /api/relations/:relationId — delete a relation

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  deleteRelation,
  getRelationById,
  updateRelation,
} from "@/lib/db/repositories/relationRepo";
import { RELATION_TYPES } from "@/lib/dsl/constants";
import { handler, parseBody, notFound } from "@/lib/api/response";

const patchSchema = z.object({
  type: z.enum(RELATION_TYPES).optional(),
  label: z.string().nullable().optional(),
});

type Params = { params: Promise<{ relationId: string }> };

export async function PATCH(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { relationId } = await ctx.params;
    const existing = await getRelationById(relationId);
    if (!existing) throw notFound("Relation");
    const body = await parseBody(req, patchSchema);
    const updated = await updateRelation(relationId, body);
    return NextResponse.json({ ok: true, data: updated });
  });
}

export async function DELETE(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { relationId } = await ctx.params;
    const existing = await getRelationById(relationId);
    if (!existing) throw notFound("Relation");
    await deleteRelation(relationId);
    return NextResponse.json({ ok: true, data: { id: relationId } });
  });
}
