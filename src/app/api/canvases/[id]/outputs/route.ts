// GET /api/canvases/:id/outputs — list outputs for a canvas

import { NextResponse, type NextRequest } from "next/server";
import { getCanvasById } from "@/lib/db/repositories/canvasRepo";
import { listOutputsByCanvas } from "@/lib/db/repositories/outputRepo";
import { handler, notFound } from "@/lib/api/response";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { id } = await ctx.params;
    const existing = await getCanvasById(id);
    if (!existing) throw notFound("Canvas");
    const outputs = await listOutputsByCanvas(id);
    return NextResponse.json({ ok: true, data: outputs });
  });
}
