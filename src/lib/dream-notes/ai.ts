import { z } from "zod";
import { llmGenerateImage, llmGenerateText } from "@/lib/llm/client";
import { getVisionModelSetting } from "@/lib/db/repositories/appSettingRepo";
import { storeFileFromBase64 } from "@/lib/storage/fileStorage";
import { recognizeDreamTextWithOcr, type OcrResult } from "@/lib/dream-notes/ocr";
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
    .enum(["text", "image_description", "recognizable_doodle", "random_doodle", "mixed", "unknown"])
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
}): Promise<DreamNoteAnswer> {
  const ocr = await recognizeDreamTextWithOcr(input.pageImageDataUrl).catch((err) => {
    console.warn("[dream-notes] OCR failed, falling back to vision-only:", err instanceof Error ? err.message : String(err));
    return null;
  });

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

  let raw: string;
  if (shouldUseTextOnlyFastPath(ocr)) {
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

  const json = extractJson(raw);
  if (!json) {
    return {
      transcription: "[手写内容]",
      language: "中文",
      intent: "text",
      reply: "这行字像刚从纸面醒来，我先把它轻轻收进这一页。再写近一点，我会更清楚地回应你。",
      memory: input.note.memory,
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
    transcription,
    language: parsed.language,
    intent,
    reply: intent === "text" ? parsed.reply || fallbackDreamReply(parsed.language) : parsed.reply ?? undefined,
    drawPrompt: intent === "draw" ? drawPrompt : undefined,
    drawStyle: parsed.drawStyle ?? undefined,
    memory: parsed.memory ?? undefined,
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

type RecognizedNoteKind =
  | "text"
  | "image_description"
  | "recognizable_doodle"
  | "random_doodle"
  | "mixed"
  | "unknown";

function decideDreamIntent(input: {
  transcription: string;
  drawPrompt: string | null | undefined;
  modelIntent: "text" | "draw";
  noteKind: RecognizedNoteKind;
  visualSubject: string | null | undefined;
}): "text" | "draw" {
  const text = input.transcription.trim();
  const prompt = input.drawPrompt?.trim() ?? "";
  const subject = input.visualSubject?.trim() ?? "";
  const source = `${text}\n${prompt}`;

  // Stage 2a: explicit creative commands always win, even if the model's
  // coarse intent label was conservative.
  if (hasExplicitDrawRequest(source)) return "draw";

  // Stage 2b: a recognizable doodle is an image seed only when it has a real
  // subject. Random lines, symbols, and vague geometric marks stay conversational.
  if (
    (input.noteKind === "recognizable_doodle" ||
      (input.noteKind === "mixed" && input.modelIntent === "draw")) &&
    hasDrawableSubject(subject)
  ) {
    return "draw";
  }

  // Stage 2c: written image descriptions can draw, but only when there is
  // enough visual detail. This prevents single words like "cat" from drawing.
  if (input.noteKind === "image_description" && looksLikeImageDescription(text)) {
    return "draw";
  }

  if (input.noteKind === "random_doodle" || input.noteKind === "unknown") {
    return "text";
  }

  // Stage 2d: keep a narrow fallback for older model responses that only set
  // intent=draw and do not provide noteKind.
  if (input.modelIntent === "draw" && looksLikeImageDescription(text)) {
    return "draw";
  }

  return "text";
}

function hasExplicitDrawRequest(text: string): boolean {
  return (
    /(?:^|[\s，。！？、])(?:请|帮我|给我|想要|我要|我想)?(?:画|绘制)(?!了)[^，。！？\n]{1,60}/.test(text) ||
    /(?:生成|生图|出图|做成|变成|变为|转成|改成|设计)(?:[\s\S]{0,60})(?:图|图片|图像|画|画面|插画|海报|头像|壁纸|简笔画|涂鸦|logo)/i.test(text) ||
    /(?:^|\s)(?:please\s+)?(?:draw|sketch|illustrate)\s+(?!the\s+word\b).{2,80}/i.test(text) ||
    /(?:generate|create|make|turn|convert|design)(?:[\s\S]{0,60})(?:image|picture|illustration|poster|avatar|wallpaper|sketch|doodle|drawing|logo)/i.test(text)
  );
}

function looksLikeImageDescription(text: string): boolean {
  if (text.length < 8) return false;
  if (/[?？]$/.test(text)) return false;

  const visualCuePatterns = [
    /(?:一只|一个|一位|一座|一片|一幅|一张|a |an |the )/i,
    /(?:猫|狗|鸟|龙|人|女孩|男孩|机器人|城堡|森林|海|天空|月亮|星空|城市|房子|花|山|船|风景|场景|character|cat|dog|castle|forest|ocean|sky|moon|city|house|flower|mountain|scene)/i,
    /(?:红|蓝|绿|金|黑|白|紫|彩色|发光|透明|柔和|明亮|昏暗|red|blue|green|gold|black|white|colorful|glowing|soft|bright|dark)/i,
    /(?:在.+里|站在|坐在|飞在|漂浮|穿着|拿着|旁边|背景|at |in |on |under |beside |wearing|holding|floating|flying|background)/i,
    /(?:水彩|油画|像素|赛博|奇幻|梦幻|电影感|构图|光线|色彩|风格|watercolor|oil painting|pixel|cyberpunk|fantasy|dreamy|cinematic|composition|lighting|style)/i,
  ];

  const cueCount = visualCuePatterns.reduce((count, pattern) => count + (pattern.test(text) ? 1 : 0), 0);
  return cueCount >= 3;
}

function hasDrawableSubject(subject: string): boolean {
  if (subject.length < 1) return false;
  return !/(?:无|没有|不清楚|看不清|未知|unknown|none|random|scribble|line|lines|shape|symbol|abstract|circle|square|triangle|乱|线条|抽象|符号|圆|方形|三角形|几何)/i.test(subject);
}

function fallbackDreamReply(language: string): string {
  return /english/i.test(language)
    ? "I will keep this mark as a quiet little sign for now. Add one clear wish, and the page will know where to bloom."
    : "我先把这一笔当作纸页上的小小信号收好。再写清一点愿望，它就会知道该往哪里发光。";
}
