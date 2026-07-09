import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { deleteDreamNote, getDreamNoteById, updateDreamNote } from "@/lib/dream-notes/repository";
import { handler, parseBody, notFound, unauthorized } from "@/lib/api/response";

const patchSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  persona: z.string().max(4000).nullable().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const { id } = await ctx.params;
    const note = await getDreamNoteById(id, user.id);
    if (!note) throw notFound("DreamNote");
    return NextResponse.json({ ok: true, data: note });
  });
}

export async function PATCH(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const { id } = await ctx.params;
    const body = await parseBody(req, patchSchema);
    const note = await updateDreamNote(id, user.id, body);
    if (!note) throw notFound("DreamNote");
    return NextResponse.json({ ok: true, data: note });
  });
}

export async function DELETE(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const { id } = await ctx.params;
    const deleted = await deleteDreamNote(id, user.id);
    if (!deleted) throw notFound("DreamNote");
    return NextResponse.json({ ok: true, data: { id } });
  });
}
