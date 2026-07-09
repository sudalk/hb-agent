import { getCloudflareEnv } from "@/lib/cloudflare/env";

export interface OcrBlock {
  text: string;
  confidence?: number;
  bbox?: { x: number; y: number; width: number; height: number };
}

export interface OcrResult {
  provider: "zhipu";
  text: string;
  confidence: number;
  blocks: OcrBlock[];
}

interface ZhipuOcrResponse {
  status?: string;
  message?: string;
  words_result?: Array<{
    words?: string;
    location?: { left?: number; top?: number; width?: number; height?: number };
    probability?: { average?: number; min?: number; variance?: number };
  }>;
  error?: { code?: string; message?: string };
}

function envValue(name: string): string | undefined {
  const cloudflareEnv = getCloudflareEnv() as Record<string, string | undefined> | null;
  return process.env[name] ?? cloudflareEnv?.[name];
}

function getOcrApiKey(): string {
  return (
    envValue("ZHIPU_OCR_API_KEY") ||
    envValue("BIGMODEL_OCR_API_KEY") ||
    envValue("OCR_API_KEY") ||
    envValue("GLM_OCR_API_KEY") ||
    envValue("ZHIPU_API_KEY") ||
    envValue("BIGMODEL_API_KEY") ||
    envValue("ZAI_API_KEY") ||
    ""
  );
}

function getOcrBaseUrl(): string {
  return (envValue("ZHIPU_OCR_BASE_URL") || "https://open.bigmodel.cn/api").replace(/\/+$/, "");
}

function getOcrTimeoutSignal(): AbortSignal | undefined {
  const ms = Number(envValue("OCR_TIMEOUT_MS") ?? "10000");
  if (!Number.isFinite(ms) || ms <= 0) return undefined;
  return AbortSignal.timeout(ms);
}

export function ocrEnabled(): boolean {
  return Boolean(getOcrApiKey());
}

export async function recognizeDreamTextWithOcr(dataUrl: string): Promise<OcrResult | null> {
  const apiKey = getOcrApiKey();
  if (!apiKey) return null;

  const parsed = parseImageDataUrl(dataUrl);
  if (!parsed) return null;

  const form = new FormData();
  form.append("file", new Blob([parsed.bytes], { type: parsed.mime }), `dream-note.${mimeToExt(parsed.mime)}`);
  form.append("tool_type", "hand_write");
  form.append("language_type", "CHN_ENG");
  form.append("probability", "true");

  const res = await fetch(`${getOcrBaseUrl()}/paas/v4/files/ocr`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: getOcrTimeoutSignal(),
  });

  const json = (await res.json().catch(() => ({}))) as ZhipuOcrResponse;
  if (!res.ok) {
    const message = json.error?.message || json.message || `HTTP ${res.status}`;
    throw new Error(`Zhipu OCR failed: ${message}`);
  }
  if (json.status && json.status !== "succeeded") {
    throw new Error(`Zhipu OCR failed: ${json.message || json.status}`);
  }

  const blocks = (json.words_result ?? [])
    .map((item): OcrBlock | null => {
      const text = item.words?.trim();
      if (!text) return null;
      return {
        text,
        confidence: item.probability?.average,
        bbox: item.location
          ? {
              x: item.location.left ?? 0,
              y: item.location.top ?? 0,
              width: item.location.width ?? 0,
              height: item.location.height ?? 0,
            }
          : undefined,
      };
    })
    .filter((item): item is OcrBlock => Boolean(item));

  if (blocks.length === 0) {
    return { provider: "zhipu", text: "", confidence: 0, blocks: [] };
  }

  const text = blocks.map((block) => block.text).join("\n");
  const confidenceValues = blocks
    .map((block) => block.confidence)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const confidence = confidenceValues.length
    ? confidenceValues.reduce((sum, value) => sum + value, 0) / confidenceValues.length
    : 0.5;

  return { provider: "zhipu", text, confidence, blocks };
}

function parseImageDataUrl(dataUrl: string): { mime: string; bytes: ArrayBuffer } | null {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const bytes = Buffer.from(match[2], "base64");
  return {
    mime: match[1],
    bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  };
}

function mimeToExt(mime: string): string {
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  if (mime.includes("webp")) return "webp";
  return "png";
}
