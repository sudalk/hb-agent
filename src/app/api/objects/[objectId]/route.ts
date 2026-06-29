// PATCH  /api/objects/:objectId — update an object (title / content / position / style)
// DELETE /api/objects/:objectId — delete an object

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { deleteObject, getObjectById, updateObject } from "@/lib/db/repositories/objectRepo";
import { objectContentSchema, objectStyleSchema, positionSchema } from "@/lib/dsl/schemas";
import { handler, parseBody, notFound } from "@/lib/api/response";

const patchSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  content: objectContentSchema.optional(),
  position: positionSchema.optional(),
  style: objectStyleSchema.nullable().optional(),
});

type Params = { params: Promise<{ objectId: string }> };

export async function GET(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { objectId } = await ctx.params;
    const obj = await getObjectById(objectId);
    if (!obj) throw notFound("Object");
    return NextResponse.json({ ok: true, data: obj });
  });
}

export async function PATCH(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { objectId } = await ctx.params;
    const existing = await getObjectById(objectId);
    if (!existing) throw notFound("Object");
    const body = await parseBody(req, patchSchema);
    const updated = await updateObject(objectId, body);
    return NextResponse.json({ ok: true, data: updated });
  });
}

export async function DELETE(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { objectId } = await ctx.params;
    const existing = await getObjectById(objectId);
    if (!existing) throw notFound("Object");
    await deleteObject(objectId);
    return NextResponse.json({ ok: true, data: { id: objectId } });
  });
}
