import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { generateDreamImage, readDreamNotePage } from "@/lib/dream-notes/ai";
import { getDreamNoteById, getDreamNoteTurnById, updateDreamNote, updateDreamNoteTurn } from "@/lib/dream-notes/repository";
import { localImageToDataUrl } from "@/lib/llm/client";
import { handler, badRequest, notFound, unauthorized } from "@/lib/api/response";
import type { DreamNoteAnswer, DreamNoteTurn } from "@/lib/dream-notes/types";

type Params = { params: Promise<{ id: string; turnId: string }> };

export async function POST(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");

    const { id, turnId } = await ctx.params;
    const note = await getDreamNoteById(id, user.id);
    if (!note) throw notFound("DreamNote");

    const turn = await getDreamNoteTurnById(note.id, turnId);
    if (!turn) throw notFound("DreamNoteTurn");
    if (turn.status === "done" || turn.status === "failed") {
      return NextResponse.json({ ok: true, data: turn });
    }

    const final = await executeDreamTurn(note.id, user.id, turn);
    return NextResponse.json({ ok: true, data: final });
  });
}

async function executeDreamTurn(
  noteId: string,
  ownerId: string,
  turn: DreamNoteTurn,
): Promise<DreamNoteTurn> {
  try {
    await updateDreamNoteTurn(noteId, turn.id, {
      status: "pending",
      error: null,
      metadata: { ...turn.metadata, phase: "vision" },
    });

    const note = await getDreamNoteById(noteId, ownerId);
    if (!note) throw new Error("Dream note disappeared");

    const pageImageDataUrl = await localImageToDataUrl(turn.input_image_url);
    if (!pageImageDataUrl) {
      throw badRequest("无法读取刚才的手写图片，请重新提交。");
    }

    const answer = await readDreamNotePage({
      note,
      pageImageDataUrl,
    });

    if (answer.intent !== "draw") {
      const final = await updateDreamNoteTurn(noteId, turn.id, {
        transcription: answer.transcription,
        language: answer.language,
        intent: "text",
        replyText: answer.reply || "我读到了。再写一点给我。",
        drawPrompt: null,
        outputImageUrl: null,
        status: "done",
        error: null,
        metadata: { phase: "done" },
      });
      await updateMemory(noteId, ownerId, answer);
      if (!final) throw new Error("Failed to update dream note turn");
      return final;
    }

    await updateDreamNoteTurn(noteId, turn.id, {
      transcription: answer.transcription,
      language: answer.language,
      intent: "draw",
      replyText: null,
      drawPrompt: answer.drawPrompt ?? null,
      status: "pending",
      error: null,
      metadata: { phase: "image", drawStyle: answer.drawStyle },
    });

    const outputImageUrl = await generateDreamImage(answer);
    const final = await updateDreamNoteTurn(noteId, turn.id, {
      transcription: answer.transcription,
      language: answer.language,
      intent: "draw",
      replyText: null,
      drawPrompt: answer.drawPrompt ?? null,
      outputImageUrl: outputImageUrl ?? null,
      status: outputImageUrl ? "done" : "failed",
      error: outputImageUrl ? null : "图像服务没有返回图片。",
      metadata: { phase: outputImageUrl ? "done" : "failed", drawStyle: answer.drawStyle },
    });
    await updateMemory(noteId, ownerId, answer);
    if (!final) throw new Error("Failed to update dream note turn");
    return final;
  } catch (err) {
    const message = err instanceof Error ? err.message : "梦幻笔记处理失败";
    const failed = await updateDreamNoteTurn(noteId, turn.id, {
      status: "failed",
      error: message,
      metadata: { ...turn.metadata, phase: "failed" },
    });
    if (!failed) throw err;
    return failed;
  }
}

async function updateMemory(noteId: string, ownerId: string, answer: DreamNoteAnswer): Promise<void> {
  if (!answer.memory?.trim()) return;
  await updateDreamNote(noteId, ownerId, { memory: answer.memory.trim() });
}
