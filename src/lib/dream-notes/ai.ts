import { z } from "zod";
import { llmGenerateImage, llmGenerateText } from "@/lib/llm/client";
import { getVisionModelSetting } from "@/lib/db/repositories/appSettingRepo";
import { storeFileFromBase64 } from "@/lib/storage/fileStorage";
import { recognizeDreamTextWithOcr, type OcrResult } from "@/lib/dream-notes/ocr";
import {
  decideDreamIntent,
  hasExplicitDrawRequest,
  looksLikeImageDescription,
} from "@/lib/dream-notes/intent";
import {
  dreamImagePrompt,
  dreamNoteSystemPrompt,
  dreamNoteTextOnlyInstruction,
  dreamNoteUserInstruction,
} from "@/lib/dream-notes/prompts";
import type { DreamNoteAnswer, DreamNoteWithTurns } from "@/lib/dream-notes/types";

const MAX_DATA_URL_LENGTH = 8 * 1024 * 1024;

const answerSchema = z.object({
  transcription: z.string().min(1).catch("[手写内容]"),
  language: z.string().min(1).catch("中文"),
  noteKind: z
    .enum([
      "text",
      "image_description",
      "recognizable_doodle",
      "random_doodle",
      "mixed_visual",
      "mixed_text",
      "mixed",
      "unknown",
    ])
    .optional()
    .nullable()
    .catch("unknown"),
  visualSubject: z.string().optional().nullable(),
  intent: z.enum(["text", "draw"]).catch("text"),
  intentReason: z.string().optional().nullable(),
  reply: z.string().optional().nullable(),
  drawPrompt: z.string().optional().nullable(),
  drawStyle: z.enum(["sketch", "doodle", "color"]).optional().nullable(),
  memory: z.string().optional().nullable(),
});

export interface DreamNoteReadDiagnostics {
  ocrDurationMs: number;
  ocrSucceeded: boolean;
  ocrConfidence?: number;
  modelDurationMs: number;
  modelMode: "text" | "vision";
  model?: string;
  noteKind: string;
}

export interface DreamNoteReadResult {
  answer: DreamNoteAnswer;
  diagnostics: DreamNoteReadDiagnostics;
}

export function parseDreamInputImage(dataUrl: string): { mime: string; base64: string } {
  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    throw new Error("图片太大，请写得短一点再提交。");
  }
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error("无效的手写图片数据。");
  }
  return { mime: match[1], base64: match[2] };
}

export async function storeDreamInputImage(dataUrl: string): Promise<{ url: string; dataUrl: string }> {
  const parsed = parseDreamInputImage(dataUrl);
  const stored = await storeFileFromBase64(parsed.base64, parsed.mime);
  return { url: stored.url, dataUrl };
}

export async function readDreamNotePage(input: {
  note: DreamNoteWithTurns;
  pageImageDataUrl: string;
}): Promise<DreamNoteReadResult> {
  const ocrStartedAt = Date.now();
  let ocrSucceeded = true;
  const ocr = await recognizeDreamTextWithOcr(input.pageImageDataUrl).catch((err) => {
    ocrSucceeded = false;
    console.warn("[dream-notes] OCR failed, falling back to vision-only:", err instanceof Error ? err.message : String(err));
    return null;
  });
  const ocrDurationMs = Date.now() - ocrStartedAt;

  const history = input.note.turns
    .filter((turn) => turn.status === "done")
    .slice(-8)
    .flatMap((turn) => [
      `书写者：${turn.transcription}`,
      turn.intent === "draw"
        ? `笔记：我画了 ${turn.draw_prompt || "一幅图"}。`
        : `笔记：${turn.reply_text || ""}`,
    ])
    .join("\n");

  const model = await getVisionModelSetting().catch(() => undefined);
  const system = dreamNoteSystemPrompt({ memory: input.note.memory, persona: input.note.persona }) + (history ? `\n\n最近几轮：\n${history}` : "");
  const ocrText = ocr?.text;
  const ocrConfidence = ocr?.confidence;
  const textOnly = shouldUseTextOnlyFastPath(ocr);

  const modelStartedAt = Date.now();
  let raw: string;
  if (textOnly) {
    raw = await llmGenerateText({
      model,
      system,
      messages: [
        {
          role: "user",
          content: dreamNoteTextOnlyInstruction({
            text: ocr.text,
            confidence: ocr.confidence,
          }),
        },
      ],
      temperature: 0.45,
    });
  } else {
    raw = await llmGenerateText({
        model,
        system,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: dreamNoteUserInstruction({
                  ocrText,
                  ocrConfidence,
                }),
              },
              { type: "image", image: input.pageImageDataUrl },
            ],
          } as never,
        ],
        temperature: 0.55,
      });
  }
  const modelDurationMs = Date.now() - modelStartedAt;

  const json = extractJson(raw);
  if (!json) {
    return {
      answer: {
        transcription: "[手写内容]",
        language: "中文",
        intent: "text",
        reply: "这行字像刚从纸面醒来，我先把它轻轻收进这一页。再写近一点，我会更清楚地回应你。",
        memory: input.note.memory,
      },
      diagnostics: {
        ocrDurationMs,
        ocrSucceeded,
        ocrConfidence,
        modelDurationMs,
        modelMode: textOnly ? "text" : "vision",
        model,
        noteKind: "unknown",
      },
    };
  }

  const parsed = answerSchema.parse(JSON.parse(json));
  const transcription = chooseTranscription(parsed.transcription, ocr);
  const intent = decideDreamIntent({
    transcription,
    drawPrompt: parsed.drawPrompt,
    modelIntent: parsed.intent,
    noteKind: parsed.noteKind ?? "unknown",
    visualSubject: parsed.visualSubject,
  });
  const drawPrompt = parsed.drawPrompt?.trim()
    || (intent === "draw"
      ? `A beautiful dreamy full-color illustration inspired by ${parsed.visualSubject?.trim() || transcription}, polished composition, luminous atmosphere, no text`
      : undefined);
  return {
    answer: {
      transcription,
      language: parsed.language,
      intent,
      reply: intent === "text" ? parsed.reply || fallbackDreamReply(parsed.language) : parsed.reply ?? undefined,
      drawPrompt: intent === "draw" ? drawPrompt : undefined,
      drawStyle: parsed.drawStyle ?? undefined,
      memory: parsed.memory ?? undefined,
    },
    diagnostics: {
      ocrDurationMs,
      ocrSucceeded,
      ocrConfidence,
      modelDurationMs,
      modelMode: textOnly ? "text" : "vision",
      model,
      noteKind: parsed.noteKind ?? "unknown",
    },
  };
}

export async function generateDreamImage(answer: DreamNoteAnswer): Promise<string | undefined> {
  if (answer.intent !== "draw" || !answer.drawPrompt?.trim()) return undefined;
  const images = await llmGenerateImage({
    prompt: dreamImagePrompt({ prompt: answer.drawPrompt, style: answer.drawStyle }),
    size: "1024x1024",
    n: 1,
  });
  return images[0]?.url;
}

function extractJson(text: string): string | null {
  const trimmed = text.trim();
  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {
    // continue
  }

  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) {
    try {
      JSON.parse(fence[1]);
      return fence[1].trim();
    } catch {
      // continue
    }
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    const candidate = trimmed.slice(start, end + 1);
    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      // continue
    }
  }
  return null;
}

function shouldUseTextOnlyFastPath(ocr: OcrResult | null): ocr is OcrResult {
  if (!ocr) return false;
  const text = ocr.text.trim();
  if (!text || ocr.confidence < 0.75 || !looksLikeUsefulText(text)) return false;
  if (dependsOnImageContext(text)) return false;
  if (hasExplicitDrawRequest(text) || looksLikeImageDescription(text)) return true;
  return looksLikeSelfContainedText(text);
}

function chooseTranscription(modelText: string, ocr: OcrResult | null): string {
  const ocrText = ocr?.text.trim();
  if (!ocrText) return modelText;

  // Handwriting OCR confidence can be conservative. Use it when it has a
  // plausible text result and the average confidence is not very low.
  if ((ocr?.confidence ?? 0) >= 0.55 && looksLikeUsefulText(ocrText)) {
    return ocrText;
  }
  return modelText;
}

function looksLikeUsefulText(text: string): boolean {
  const compact = text.replace(/\s+/g, "");
  if (compact.length < 1) return false;
  if (/^[\W_]+$/.test(compact)) return false;
  return true;
}

function dependsOnImageContext(text: string): boolean {
  return /(?:这个|这张|这幅|这里|那里|上面|下面|左边|右边|旁边|图里|图片|画面|涂鸦|箭头|圈出|圈起来|它|this|that|it|here|there|image|picture|doodle|arrow|circled)/i.test(text);
}

function looksLikeSelfContainedText(text: string): boolean {
  const compact = text.replace(/\s+/g, "");
  if (compact.length >= 4) return true;
  return /[?？!！。.]$/.test(text);
}

function fallbackDreamReply(language: string): string {
  return /english/i.test(language)
    ? "I will keep this mark as a quiet little sign for now. Add one clear wish, and the page will know where to bloom."
    : "我先把这一笔当作纸页上的小小信号收好。再写清一点愿望，它就会知道该往哪里发光。";
}
