// GET    /api/canvases/:id — get a canvas with all DSL entities (owner only)
// PATCH  /api/canvases/:id — update title / metadata
// DELETE /api/canvases/:id — delete a canvas

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { deleteCanvas, getCanvasById, updateCanvas } from "@/lib/db/repositories/canvasRepo";
import { getSession } from "@/lib/auth/session";
import { handler, parseBody, notFound, unauthorized, forbidden } from "@/lib/api/response";

const patchSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  version: z.number().optional(),
});

type Params = { params: Promise<{ id: string }> };

/** Check session + ownership. Returns user or throws. */
async function requireOwner(canvasId: string) {
  const user = await getSession();
  if (!user) throw unauthorized("请先登录");
  const canvas = await getCanvasById(canvasId);
  if (!canvas) throw notFound("Canvas");
  if (canvas.owner_id !== user.id) throw forbidden("无权访问此画板");
  return { user, canvas };
}

export async function GET(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { id } = await ctx.params;
    const { canvas } = await requireOwner(id);
    return NextResponse.json({ ok: true, data: canvas });
  });
}

export async function PATCH(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { id } = await ctx.params;
    await requireOwner(id);
    const body = await parseBody(req, patchSchema);
    await updateCanvas(id, body);
    const canvas = await getCanvasById(id);
    return NextResponse.json({ ok: true, data: canvas });
  });
}

export async function DELETE(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { id } = await ctx.params;
    await requireOwner(id);
    await deleteCanvas(id);
    return NextResponse.json({ ok: true, data: { id } });
  });
}
