import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { createDreamNote, listDreamNotes } from "@/lib/dream-notes/repository";
import { handler, parseBody, unauthorized } from "@/lib/api/response";

const createSchema = z.object({
  title: z.string().min(1).max(120),
  persona: z.string().max(4000).optional(),
});

export async function GET() {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const notes = await listDreamNotes(user.id);
    return NextResponse.json({ ok: true, data: notes });
  });
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const body = await parseBody(req, createSchema);
    const note = await createDreamNote({
      ownerId: user.id,
      title: body.title,
      persona: body.persona ?? null,
    });
    return NextResponse.json({ ok: true, data: note });
  });
}
