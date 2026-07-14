import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { generateDreamImage, readDreamNotePage } from "@/lib/dream-notes/ai";
import { getDreamNoteById, getDreamNoteTurnById, updateDreamNote, updateDreamNoteTurn } from "@/lib/dream-notes/repository";
import { localImageToDataUrl } from "@/lib/llm/client";
import { runInBackground } from "@/lib/cloudflare/env";
import { recordOperation, type OperationLogInput } from "@/lib/db/repositories/operationLogRepo";
import { getDefaultImageModelSetting } from "@/lib/db/repositories/appSettingRepo";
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
  const turnStartedAt = Date.now();
  const log = (input: Omit<OperationLogInput, "userId" | "category" | "resourceType" | "resourceId">) => {
    runInBackground(recordOperation({
      ...input,
      userId: ownerId,
      category: "dream_notes",
      resourceType: "dream_note_turn",
      resourceId: turn.id,
    }));
  };
  try {
    await updateDreamNoteTurn(noteId, turn.id, {
      status: "pending",
      error: null,
      metadata: { ...turn.metadata, phase: "vision" },
    });

    const note = await getDreamNoteById(noteId, ownerId);
    if (!note) throw new Error("Dream note disappeared");

    const assetStartedAt = Date.now();
    const pageImageDataUrl = await localImageToDataUrl(turn.input_image_url);
    if (!pageImageDataUrl) {
      throw badRequest("无法读取刚才的手写图片，请重新提交。");
    }
    log({ action: "asset.load", status: "success", durationMs: Date.now() - assetStartedAt });

    const readResult = await readDreamNotePage({
      note,
      pageImageDataUrl,
    });
    const { answer, diagnostics } = readResult;
    log({
      action: "ocr",
      status: diagnostics.ocrSucceeded ? "success" : "failed",
      durationMs: diagnostics.ocrDurationMs,
      errorCode: diagnostics.ocrSucceeded ? null : "ocr_fallback",
      metadata: { confidence: diagnostics.ocrConfidence ?? null },
    });
    log({
      action: "interpret",
      status: "success",
      durationMs: diagnostics.modelDurationMs,
      model: diagnostics.model,
      intent: answer.intent,
      metadata: { mode: diagnostics.modelMode, noteKind: diagnostics.noteKind },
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
      log({ action: "turn.complete", status: "success", durationMs: Date.now() - turnStartedAt, intent: "text" });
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

    const imageStartedAt = Date.now();
    const imageModelPromise = getDefaultImageModelSetting().catch(() => undefined);
    let outputImageUrl: string | undefined;
    try {
      outputImageUrl = await generateDreamImage(answer);
      log({
        action: "image.generate",
        status: outputImageUrl ? "success" : "failed",
        durationMs: Date.now() - imageStartedAt,
        model: await imageModelPromise,
        intent: "draw",
        errorCode: outputImageUrl ? null : "image_empty",
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "图像生成失败";
      log({
        action: "image.generate",
        status: "failed",
        durationMs: Date.now() - imageStartedAt,
        model: await imageModelPromise,
        intent: "draw",
        errorCode: classifyErrorCode(message),
        errorMessage: message,
      });
      throw err;
    }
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
    log({
      action: "turn.complete",
      status: outputImageUrl ? "success" : "failed",
      durationMs: Date.now() - turnStartedAt,
      intent: "draw",
      errorCode: outputImageUrl ? null : "image_empty",
    });
    return final;
  } catch (err) {
    const message = err instanceof Error ? err.message : "梦幻笔记处理失败";
    log({
      action: "turn.complete",
      status: "failed",
      durationMs: Date.now() - turnStartedAt,
      errorCode: classifyErrorCode(message),
      errorMessage: message,
    });
    const failed = await updateDreamNoteTurn(noteId, turn.id, {
      status: "failed",
      error: message,
      metadata: { ...turn.metadata, phase: "failed" },
    });
    if (!failed) throw err;
    return failed;
  }
}

function classifyErrorCode(message: string): string {
  if (/OCR/i.test(message)) return "ocr_error";
  if (/Image API HTTP 503|service unavailable/i.test(message)) return "image_503";
  if (/Image API HTTP 429|rate limit/i.test(message)) return "image_rate_limit";
  if (/timeout|timed out|aborted/i.test(message)) return "timeout";
  if (/R2|storage|存储/i.test(message)) return "storage_error";
  if (/Vision API/i.test(message)) return "vision_error";
  return "unknown_error";
}

async function updateMemory(noteId: string, ownerId: string, answer: DreamNoteAnswer): Promise<void> {
  if (!answer.memory?.trim()) return;
  await updateDreamNote(noteId, ownerId, { memory: answer.memory.trim() });
}
