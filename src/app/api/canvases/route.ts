// POST /api/canvases — create a canvas (requires login, owner = current user)
// GET  /api/canvases — list current user's canvases (lightweight)
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createCanvasRecord, listCanvases } from "@/lib/db/repositories/canvasRepo";
import { getSession } from "@/lib/auth/session";
import { handler, parseBody, unauthorized } from "@/lib/api/response";

const createSchema = z.object({
  title: z.string().min(1).max(200),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const body = await parseBody(req, createSchema);
    const canvas = await createCanvasRecord({ title: body.title, ownerId: user.id, metadata: body.metadata });
    return NextResponse.json({ ok: true, data: canvas });
  });
}

export async function GET() {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const canvases = await listCanvases(user.id);
    return NextResponse.json({ ok: true, data: canvases });
  });
}
