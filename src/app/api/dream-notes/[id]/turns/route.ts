import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { storeDreamInputImage } from "@/lib/dream-notes/ai";
import {
  createDreamNoteTurn,
  getDreamNoteById,
  listDreamNoteTurns,
} from "@/lib/dream-notes/repository";
import { handler, parseBody, badRequest, notFound, unauthorized, serviceUnavailable } from "@/lib/api/response";
import { R2StorageError } from "@/lib/storage/fileStorage";
import { runInBackground } from "@/lib/cloudflare/env";
import { recordOperation } from "@/lib/db/repositories/operationLogRepo";

const createTurnSchema = z.object({
  imageDataUrl: z.string().min(32),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const { id } = await ctx.params;
    const note = await getDreamNoteById(id, user.id);
    if (!note) throw notFound("DreamNote");
    const turns = await listDreamNoteTurns(id);
    return NextResponse.json({ ok: true, data: turns });
  });
}

export async function POST(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const startedAt = Date.now();
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const { id } = await ctx.params;
    const note = await getDreamNoteById(id, user.id);
    if (!note) throw notFound("DreamNote");

    const body = await parseBody(req, createTurnSchema);
    const inputImage = await storeDreamInputImage(body.imageDataUrl).catch((err) => {
      if (err instanceof R2StorageError) {
        throw serviceUnavailable("存储服务暂时不可用，请稍后重试。", {
          retriable: err.retriable,
          code: err.code,
        });
      }
      throw badRequest(err instanceof Error ? err.message : "无效的手写图片数据");
    });

    const turn = await createDreamNoteTurn({
      noteId: note.id,
      inputImageUrl: inputImage.url,
      transcription: "正在读你的笔迹",
      language: "中文",
      intent: "text",
      status: "pending",
      metadata: { phase: "vision" },
    });
    runInBackground(recordOperation({
      userId: user.id,
      category: "dream_notes",
      action: "turn.create",
      resourceType: "dream_note_turn",
      resourceId: turn.id,
      status: "success",
      durationMs: Date.now() - startedAt,
    }));

    return NextResponse.json({ ok: true, data: turn }, { status: 202 });
  });
}
