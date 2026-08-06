// LLM client — wires up the OpenAI-compatible relay API.
//
// The relay (https://www.inroi.shop/v1) exposes:
//   - POST /chat/completions  → GPT-5.5 chat (supports vision + streaming)
//   - POST /images/generations → gpt-image-2 image generation
//   - GET  /models            → list available models
//
// Chat and image use **separate API keys** (per the reference implementation):
//   - Chat:  OPENAI_CHAT_API_KEY / CHAT_API_KEY / OPENAI_API_KEY (fallback)
//   - Image: OPENAI_IMAGE_API_KEY / IMAGE_API_KEY / OPENAI_API_KEY (fallback)
//
// For chat we still use the Vercel AI SDK (`generateObject` / `generateText`)
// via a custom `createOpenAI({ baseURL, apiKey })` provider, so structured
// output and tool calls keep working. Image generation uses raw fetch because
// the AI SDK's image API surface is less stable across relay implementations.
//
// Stub mode: if no chat key is configured, chat calls return schema-shaped
// placeholders so the full loop can be demoed offline. Image calls without an
// image key return a placeholder URL.

import { createOpenAI } from "@ai-sdk/openai";
import { generateText, type CoreMessage } from "ai";
import { z } from "zod";
import { getCloudflareEnv } from "@/lib/cloudflare/env";
import { getDefaultChatModelSetting, getDefaultImageModelSetting } from "@/lib/db/repositories/appSettingRepo";
import { getSeedreamModel } from "@/lib/image-workshop/models";
import { generateSeedreamImages } from "@/lib/image-workshop/seedream";
import type { ImageWorkshopMode, SeedreamModelId } from "@/lib/image-workshop/types";

// ────────────────────────────────────────────────────────────────
// Config
// ────────────────────────────────────────────────────────────────

function envValue(name: string): string | undefined {
  const cloudflareEnv = getCloudflareEnv() as Record<string, string | undefined> | null;
  return process.env[name] ?? cloudflareEnv?.[name];
}

const RELAY_BASE_URL = envValue("OPENAI_BASE_URL") ?? "https://www.inroi.shop/v1";
const DEFAULT_CHAT_MODEL = envValue("DEFAULT_LLM_MODEL") ?? "gpt-5.5";
const DEFAULT_IMAGE_MODEL = envValue("DEFAULT_IMAGE_MODEL") ?? "gpt-image-2";

// Per-request timeout. gpt-5.5 is a reasoning model — structured generation on
// a big schema can legitimately take 30-90s, but a *hung* request must not
// block forever (it would leave the AgentRun stuck in "thinking"). 120s is a
// safe upper bound; override with LLM_TIMEOUT_MS in env.
const LLM_TIMEOUT_MS = Number(envValue("LLM_TIMEOUT_MS") ?? "120000");
// Image generation via the relay can be slow — gpt-image-2 takes ~20-35s from
// a local client, but from Cloudflare's edge the relay (www.inroi.shop) is
// 5-9x slower for the image endpoint (the 2.7MB response transfers slowly).
// Observed: >180s from Cloudflare. Give it plenty of room: 300s. Override
// with IMAGE_TIMEOUT_MS in env.
const IMAGE_TIMEOUT_MS = Number(envValue("IMAGE_TIMEOUT_MS") ?? "300000");

function getTimeoutSignal(): AbortSignal | undefined {
  if (!Number.isFinite(LLM_TIMEOUT_MS) || LLM_TIMEOUT_MS <= 0) return undefined;
  return AbortSignal.timeout(LLM_TIMEOUT_MS);
}

function getImageTimeoutSignal(): AbortSignal | undefined {
  if (!Number.isFinite(IMAGE_TIMEOUT_MS) || IMAGE_TIMEOUT_MS <= 0) return undefined;
  return AbortSignal.timeout(IMAGE_TIMEOUT_MS);
}

// ────────────────────────────────────────────────────────────────
// API key management (multi-key with round-robin + failure retry)
// ────────────────────────────────────────────────────────────────
//
// Relay rate-limits per key and occasionally returns 500/429 under concurrent
// load. To smooth that out we support multiple keys per surface (chat / image),
// comma-separated in `*_API_KEYS`. When a request fails (500/429/timeout) we
// rotate to the next key and retry, up to one full pass over all keys.
//
// Env vars (in priority order):
//   OPENAI_IMAGE_API_KEYS  (multi, comma-sep)  >  OPENAI_IMAGE_API_KEY  >  OPENAI_API_KEY
//   OPENAI_CHAT_API_KEYS   (multi, comma-sep)  >  OPENAI_CHAT_API_KEY   >  OPENAI_API_KEY
//
// A single key still works — you just get no rotation on failure.

function parseKeys(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

function getImageApiKeys(): string[] {
  const multi = parseKeys(envValue("OPENAI_IMAGE_API_KEYS"));
  if (multi.length > 0) return multi;
  const single = getImageApiKey();
  return single ? [single] : [];
}

function getChatApiKeys(): string[] {
  const multi = parseKeys(envValue("OPENAI_CHAT_API_KEYS"));
  if (multi.length > 0) return multi;
  const single = getChatApiKey();
  return single ? [single] : [];
}

// Round-robin cursor so concurrent requests spread across keys.
let imageKeyCursor = 0;
let chatKeyCursor = 0;

function nextImageKey(): string {
  const keys = getImageApiKeys();
  if (keys.length === 0) return "";
  return keys[imageKeyCursor++ % keys.length];
}
function nextChatKey(): string {
  const keys = getChatApiKeys();
  if (keys.length === 0) return "";
  return keys[chatKeyCursor++ % keys.length];
}

/** True if the error looks transient (worth retrying with another key). */
function isTransientError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  // HTTP 429 (rate limit), 500/502/503/504, timeouts, aborts, "Bad gateway",
  // "Service Unavailable", socket hang up, etc.
  return (
    /HTTP\s+429/i.test(msg) ||
    /HTTP\s+5\d\d/i.test(msg) ||
    /timeout|timed?\s*out|aborted|abort/i.test(msg) ||
    /bad\s+gateway|service\s+unavailable|socket\s+hang|ECONNRESET|ETIMEDOUT/i.test(msg)
  );
}

/**
 * Run an async fn against each key in turn until one succeeds, or all fail.
 * The fn receives the apiKey to use. On a transient error we rotate to the
 * next key and retry; on a non-transient error we re-throw immediately.
 */
async function withKeyRotation<T>(
  pickKey: () => string,
  fn: (apiKey: string) => Promise<T>,
  label: string,
): Promise<T> {
  const keys = label === "image" ? getImageApiKeys() : getChatApiKeys();
  if (keys.length === 0) {
    throw new Error(`${label} API key not configured (set OPENAI_${label.toUpperCase()}_API_KEY)`);
  }
  // Try every key once. On the last attempt, let the error propagate.
  let lastErr: unknown;
  for (let attempt = 0; attempt < keys.length; attempt++) {
    const key = pickKey();
    if (!key) {
      throw new Error(`${label} API key not configured`);
    }
    try {
      return await fn(key);
    } catch (err) {
      lastErr = err;
      if (attempt < keys.length - 1 && isTransientError(err)) {
        console.warn(`[${label}] key #${attempt} failed transiently, rotating: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }
      // Non-transient, or last attempt — re-throw
      throw err;
    }
  }
  throw lastErr ?? new Error(`${label} API: all keys exhausted`);
}

function getChatApiKey(): string {
  return (
    envValue("OPENAI_CHAT_API_KEY") ||
    envValue("CHAT_API_KEY") ||
    envValue("OPENAI_API_KEY") ||
    envValue("API_KEY") ||
    ""
  );
}

function getImageApiKey(): string {
  return (
    envValue("OPENAI_IMAGE_API_KEY") ||
    envValue("IMAGE_API_KEY") ||
    envValue("OPENAI_API_KEY") ||
    envValue("API_KEY") ||
    ""
  );
}

export function llmStubMode(): boolean {
  return getChatApiKeys().length === 0;
}

export function llmImageStubMode(): boolean {
  return getImageApiKeys().length === 0 && !hasArkApiKey();
}

export function getDefaultChatModel(): string {
  return DEFAULT_CHAT_MODEL;
}

export function getDefaultImageModel(): string {
  return DEFAULT_IMAGE_MODEL;
}

export function getRelayBaseUrl(): string {
  return RELAY_BASE_URL;
}

async function getConfiguredChatModel(): Promise<string> {
  return getDefaultChatModelSetting().catch(() => DEFAULT_CHAT_MODEL);
}

async function getConfiguredImageModel(): Promise<string> {
  return getDefaultImageModelSetting().catch(() => DEFAULT_IMAGE_MODEL);
}

function hasArkApiKey(): boolean {
  return Boolean(
    envValue("ARK_API_KEY") ||
    envValue("VOLCENGINE_ARK_API_KEY") ||
    envValue("SEEDREAM_API_KEY"),
  );
}

// ────────────────────────────────────────────────────────────────
// Provider (for AI SDK)
// ────────────────────────────────────────────────────────────────

function resolveChatProvider() {
  // Pick from the chat key pool (round-robin) so concurrent requests spread
  // across keys. Falls back to the single key if the pool isn't configured.
  const apiKey = nextChatKey() || getChatApiKey();
  if (!apiKey) throw new Error("Chat API key not configured (set OPENAI_CHAT_API_KEY)");
  return createOpenAI({
    baseURL: RELAY_BASE_URL,
    apiKey,
    // The relay expects Bearer auth, which is AI SDK's default.
    name: "relay",
  });
}

function resolveChatModel(modelName: string) {
  const provider = resolveChatProvider();
  // `provider(modelName)` is the AI SDK v1 callable syntax.
  return provider(modelName);
}

// ────────────────────────────────────────────────────────────────
// Chat: structured object generation
// ────────────────────────────────────────────────────────────────

export interface GenerateObjectParams<T> {
  model?: string;
  system: string;
  messages: CoreMessage[];
  schema: z.ZodType<T>;
  temperature?: number;
}

export async function llmGenerateObject<T>(
  params: GenerateObjectParams<T>,
): Promise<{ object: T; raw?: string }> {
  if (llmStubMode()) {
    return { object: stubObject(params.schema), raw: "[stub mode: no chat key]" };
  }

  const model = resolveChatModel(params.model ?? (await getConfiguredChatModel()));
  const schema = params.schema;

  // NOTE: We deliberately do NOT use AI SDK's `generateObject({ mode: "json" })`.
  // It sends `response_format: { type: "json_schema", strict: true, schema: <draft-07> }`,
  // which many relay/proxy APIs (e.g. www.inroi.shop) don't implement — the
  // request then hangs until the timeout instead of returning an error. The
  // fallback path (`generateText` + manual JSON parse) uses plain chat
  // completions, which works on every OpenAI-compatible endpoint and is also
  // measurably faster here (~10s vs >120s stuck + timeout).
  const jsonSchema = zodToJsonSchemaSafe(schema);
  const schemaStr = JSON.stringify(jsonSchema, null, 2);

  // Append a "return JSON only" instruction to the last user message.
  const messagesWithInstruction: CoreMessage[] = params.messages.map((m, i) => {
    if (i === params.messages.length - 1 && m.role === "user") {
      const content = typeof m.content === "string"
        ? m.content
        : Array.isArray(m.content)
          ? m.content.map((c: { type: string; text?: string }) => c.type === "text" ? c.text ?? "" : "").join("")
          : "";
      return {
        role: "user" as const,
        content: content + "\n\n# 输出要求\n你必须返回符合以下 JSON Schema 的纯 JSON（不要 markdown 代码块，不要解释，只返回 JSON）：\n\n" + schemaStr,
      };
    }
    return m;
  });

  // maxRetries: 0 — we let withKeyRotation handle retries across keys. AI SDK's
  // internal retry would otherwise stack on top of key rotation and amplify
  // the wall-clock time on transient errors.
  const textResult = await generateText({
    model,
    system: params.system + "\n\n你必须且只能返回符合 JSON Schema 的 JSON 对象，不要包含任何其他文字。",
    messages: messagesWithInstruction,
    temperature: params.temperature ?? 0.7,
    maxRetries: 0,
    abortSignal: getTimeoutSignal(),
  });

  const text = textResult.text.trim();
  // Extract JSON from the response (handles ```json ... ``` wrapping)
  const jsonStr = extractJson(text);
  if (!jsonStr) {
    throw new Error(`LLM response is not valid JSON: ${text.slice(0, 200)}`);
  }

  const parsed = JSON.parse(jsonStr);
  // Validate with Zod (use safeParse to be lenient on minor schema drift)
  const validated = schema.safeParse(parsed);
  if (validated.success) {
    return { object: validated.data, raw: text };
  }
  // If Zod validation fails, return the raw parsed object (best-effort)
  console.warn("[llm] Zod validation failed, returning raw object:", validated.error.issues.slice(0, 3));
  return { object: parsed as T, raw: text };
}

/** Extract the first JSON object from a text that may contain markdown fences. */
function extractJson(text: string): string | null {
  // Try direct parse first
  try {
    JSON.parse(text);
    return text;
  } catch {
    // continue
  }
  // Try extracting from ```json ... ``` or ``` ... ```
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    try {
      JSON.parse(fenceMatch[1]);
      return fenceMatch[1].trim();
    } catch {
      // continue
    }
  }
  // Try finding the first { ... } block
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    const candidate = text.slice(start, end + 1);
    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      // continue
    }
  }
  return null;
}

// ────────────────────────────────────────────────────────────────
// Chat: free-form text (supports multimodal vision content)
// ────────────────────────────────────────────────────────────────

export interface GenerateTextParams {
  model?: string;
  system: string;
  messages: CoreMessage[];
  temperature?: number;
}

export async function llmGenerateText(params: GenerateTextParams): Promise<string> {
  if (llmStubMode()) {
    return "[stub mode] LLM not configured. Set OPENAI_CHAT_API_KEY in .env to enable real generation.";
  }
  // For multimodal (image) content, use raw fetch instead of AI SDK — the relay
  // sometimes returns SSE error streams that AI SDK can't parse.
  const hasImageContent = params.messages.some(
    (m) => Array.isArray(m.content) && m.content.some((c: { type?: string }) => c.type === "image"),
  );
  if (hasImageContent) {
    return llmGenerateTextRaw(params);
  }
  const result = await generateText({
    model: resolveChatModel(params.model ?? (await getConfiguredChatModel())),
    system: params.system,
    messages: params.messages,
    temperature: params.temperature ?? 0.7,
    abortSignal: getTimeoutSignal(),
  });
  return result.text;
}

/** Raw fetch version that handles SSE error streams from the relay. */
async function llmGenerateTextRaw(params: GenerateTextParams): Promise<string> {
  const model = params.model ?? (await getConfiguredChatModel());

  // Convert AI SDK message format to OpenAI API format
  const buildMessages = () => [
    ...(params.system ? [{ role: "system", content: params.system }] : []),
    ...params.messages.map((m) => {
      if (typeof m.content === "string") {
        return { role: m.role, content: m.content };
      }
      // Convert multimodal content parts
      const parts = (m.content as Array<{ type: string; text?: string; image?: string }>).map((c) => {
        if (c.type === "text") return { type: "text", text: c.text ?? "" };
        if (c.type === "image" && c.image) {
          // AI SDK uses data URLs directly; OpenAI API wants image_url format
          return { type: "image_url", image_url: { url: c.image } };
        }
        return { type: "text", text: "" };
      });
      return { role: m.role, content: parts };
    }),
  ];

  return withKeyRotation(nextChatKey, async (apiKey) => {
    const res = await fetch(`${RELAY_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: buildMessages(),
        temperature: params.temperature ?? 0.7,
      }),
      signal: getTimeoutSignal(),
    });

    // If response is SSE (text/event-stream), parse the error
    const contentType = res.headers.get("content-type") ?? "";
    if (!res.ok || contentType.includes("text/event-stream")) {
      const text = await res.text().catch(() => "");
      // Try to extract error from SSE stream
      const errMatch = text.match(/data:\s*(.+)/);
      if (errMatch) {
        throw new Error(`Vision API error: ${errMatch[1].slice(0, 200)}`);
      }
      throw new Error(`Vision API HTTP ${res.status}: ${text.slice(0, 200)}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message: string };
    };
    if (json.error) throw new Error(`Vision API error: ${json.error.message}`);
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new Error("Vision API returned no content");
    return content;
  }, "chat");
}

// ────────────────────────────────────────────────────────────────
// Image generation (raw fetch — matches reference implementation)
// ────────────────────────────────────────────────────────────────

export interface GenerateImageParams {
  prompt: string;
  model?: string;
  size?: "1024x1024" | "512x512" | "256x256" | (string & {});
  n?: number;
}

export interface GeneratedImage {
  url: string;       // local URL if we downloaded/saved; or remote URL
  remoteUrl?: string; // original remote URL (may expire)
  revisedPrompt?: string;
  size: string;
}

const SEEDREAM_ALIASES: Record<string, SeedreamModelId> = {
  "seedream-5-lite": "doubao-seedream-5-0-260128",
  "seedream-5.0-lite": "doubao-seedream-5-0-260128",
  "seedream-4.5": "doubao-seedream-4-5-251128",
  "seedream-4-5": "doubao-seedream-4-5-251128",
  "seedream-4.0": "doubao-seedream-4-0-250828",
  "seedream-4-0": "doubao-seedream-4-0-250828",
  "doubao-seedream-5-0-260128": "doubao-seedream-5-0-260128",
  "doubao-seedream-4-5-251128": "doubao-seedream-4-5-251128",
  "doubao-seedream-4-0-250828": "doubao-seedream-4-0-250828",
};

function splitImageModelPreference(value: string): string[] {
  return value
    .split(/[|,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function asSeedreamModel(value: string): SeedreamModelId | null {
  return SEEDREAM_ALIASES[value.trim().toLowerCase()] ?? null;
}

function seedreamSize(model: SeedreamModelId, requested?: string): string {
  const supported = getSeedreamModel(model).sizes;
  if (requested && supported.includes(requested)) return requested;
  return supported[0];
}

async function llmGenerateImageWithSeedream(
  params: GenerateImageParams,
  model: SeedreamModelId,
): Promise<GeneratedImage[]> {
  const count = Math.max(1, Math.min(params.n ?? 1, 10));
  const mode: ImageWorkshopMode = count > 1 ? "image_series" : "text_to_image";
  const result = await generateSeedreamImages({
    ownerId: "system",
    title: "Image generation",
    mode,
    prompt: params.prompt,
    model,
    size: seedreamSize(model, params.size),
    outputFormat: getSeedreamModel(model).outputFormats.includes("png") ? "png" : "jpeg",
    watermark: false,
    inputImageUrls: [],
    maxImages: count,
    optimizeMode: "standard",
  });
  return result.storedUrls.map((url, index) => ({
    url,
    revisedPrompt: params.prompt,
    size: result.remoteSizes[index] ?? seedreamSize(model, params.size),
  }));
}

async function llmGenerateImageWithRelay(
  params: GenerateImageParams,
  model: string,
): Promise<GeneratedImage[]> {
  const body = {
    model,
    prompt: params.prompt,
    n: params.n ?? 1,
    size: params.size ?? "1024x1024",
  };

  return withKeyRotation(nextImageKey, async (apiKey) => {
    const res = await fetch(`${RELAY_BASE_URL}/images/generations`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: getImageTimeoutSignal(),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Image API HTTP ${res.status}: ${text.slice(0, 300)}`);
    }

    const json = (await res.json()) as {
      data?: Array<{ url?: string; b64_json?: string; revised_prompt?: string }>;
      error?: { message: string };
    };

    if (json.error) {
      throw new Error(`Image API error: ${json.error.message}`);
    }
    if (!json.data || json.data.length === 0) {
      throw new Error("Image API returned no data");
    }

    // Persist each returned image locally so we can serve it from /uploads.
    const { storeFileFromBase64, storeFileFromUrl } = require("@/lib/storage/fileStorage") as {
      storeFileFromBase64: (b64: string, mime: string) => Promise<{ url: string }>;
      storeFileFromUrl: (url: string) => Promise<{ url: string }>;
    };

    const results: GeneratedImage[] = [];
    for (const item of json.data) {
      let localUrl: string;
      if (item.b64_json) {
        const stored = await storeFileFromBase64(item.b64_json, "image/png");
        localUrl = stored.url;
      } else if (item.url) {
        const stored = await storeFileFromUrl(item.url);
        localUrl = stored.url;
      } else {
        continue;
      }
      results.push({
        url: localUrl,
        remoteUrl: item.url,
        revisedPrompt: item.revised_prompt,
        size: body.size,
      });
    }

    if (results.length === 0) throw new Error("Image API returned no usable images");
    return results;
  }, "image");
}

export async function llmGenerateImage(
  params: GenerateImageParams,
): Promise<GeneratedImage[]> {
  const configuredModel = params.model ?? (await getConfiguredImageModel());
  const candidates = splitImageModelPreference(configuredModel);
  const preferences = candidates.length > 0 ? candidates : [DEFAULT_IMAGE_MODEL];
  if (
    getImageApiKeys().length === 0 &&
    !preferences.some((candidate) => asSeedreamModel(candidate) && hasArkApiKey())
  ) {
    return [{
      url: "https://placehold.co/1024x1024/png?text=stub+image",
      revisedPrompt: params.prompt,
      size: params.size ?? "1024x1024",
    }];
  }

  let lastErr: unknown;
  for (const candidate of preferences) {
    const seedreamModel = asSeedreamModel(candidate);
    try {
      if (seedreamModel) {
        return await llmGenerateImageWithSeedream(params, seedreamModel);
      }
      return await llmGenerateImageWithRelay(params, candidate);
    } catch (err) {
      lastErr = err;
      console.warn("[image] generation candidate failed:", candidate, err instanceof Error ? err.message : String(err));
    }
  }

  throw lastErr ?? new Error("Image generation failed");
}

// ────────────────────────────────────────────────────────────────
// Image editing (image-to-image via /images/edits)
// ────────────────────────────────────────────────────────────────

export interface EditImageParams {
  imageBuffer: Uint8Array;   // original image bytes
  prompt: string;            // edit instruction
  model?: string;
  size?: "1024x1024" | "512x512" | "256x256" | (string & {});
  n?: number;
  mask?: Uint8Array;         // optional mask for inpainting
}

export async function llmEditImage(
  params: EditImageParams,
): Promise<GeneratedImage[]> {
  if (llmImageStubMode()) {
    return [{
      url: "https://placehold.co/1024x1024/png?text=stub+edit",
      revisedPrompt: params.prompt,
      size: params.size ?? "1024x1024",
    }];
  }

  // The configured image model may be a comma-separated fallback list
  // (e.g. "gpt-image-2,seedream-5-lite"). The /images/edits endpoint only
  // accepts a single model name per call, so we split the preference list
  // and try each candidate until one works. Seedream models route through
  // a different path (see llmGenerateImageWithSeedream); for image edits we
  // only try the relay candidates here.
  const configuredModel = params.model ?? (await getConfiguredImageModel());
  const candidates = splitImageModelPreference(configuredModel);
  const relayCandidates = candidates.filter((c) => !asSeedreamModel(c));
  const tryList = relayCandidates.length > 0 ? relayCandidates : [DEFAULT_IMAGE_MODEL];

  const buildBody = (model: string, apiKey: string) => {
    const formData = new FormData();
    formData.append("model", model);
    formData.append("prompt", params.prompt);
    formData.append("n", String(params.n ?? 1));
    formData.append("size", params.size ?? "1024x1024");

    // OpenAI /images/edits expects a file upload
    const blob = new Blob([Buffer.from(params.imageBuffer)], { type: "image/png" });
    formData.append("image", blob, "input.png");
    if (params.mask) {
      const maskBlob = new Blob([Buffer.from(params.mask)], { type: "image/png" });
      formData.append("mask", maskBlob, "mask.png");
    }
    return formData;
  };

  let lastErr: unknown;
  for (const candidateModel of tryList) {
    try {
      return await withKeyRotation(nextImageKey, async (apiKey) => {
        const res = await fetch(`${RELAY_BASE_URL}/images/edits`, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}` },
          body: buildBody(candidateModel, apiKey),
          signal: getImageTimeoutSignal(),
        });

        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`Image edit API HTTP ${res.status}: ${text.slice(0, 300)}`);
        }

        const json = (await res.json()) as {
          data?: Array<{ url?: string; b64_json?: string; revised_prompt?: string }>;
          error?: { message: string };
        };

        if (json.error) throw new Error(`Image edit API error: ${json.error.message}`);
        if (!json.data || json.data.length === 0) throw new Error("Image edit API returned no data");

        const { storeFileFromBase64, storeFileFromUrl } = require("@/lib/storage/fileStorage") as {
          storeFileFromBase64: (b64: string, mime: string) => Promise<{ url: string }>;
          storeFileFromUrl: (url: string) => Promise<{ url: string }>;
        };

        const results: GeneratedImage[] = [];
        for (const item of json.data) {
          let localUrl: string;
          if (item.b64_json) {
            const stored = await storeFileFromBase64(item.b64_json, "image/png");
            localUrl = stored.url;
          } else if (item.url) {
            const stored = await storeFileFromUrl(item.url);
            localUrl = stored.url;
          } else {
            continue;
          }
          results.push({
            url: localUrl,
            remoteUrl: item.url,
            revisedPrompt: item.revised_prompt,
            size: params.size ?? "1024x1024",
          });
        }
        if (results.length === 0) throw new Error("Image edit API returned no usable images");
        return results;
      }, "image");
    } catch (err) {
      lastErr = err;
      console.warn(`[image-edit] candidate "${candidateModel}" failed:`, err instanceof Error ? err.message : String(err));
    }
  }
  throw lastErr ?? new Error("Image edit failed: all candidates exhausted");
}

// ────────────────────────────────────────────────────────────────
// Helpers for reading local images into base64 data URLs (for vision)
// ────────────────────────────────────────────────────────────────

import { getStoredFileDataUrl } from "@/lib/storage/fileStorage";

/**
 * Read a local image file (relative URL like /uploads/xxx.png) and return
 * a base64 data URL. Used to send images to the vision-capable LLM without
 * requiring a publicly accessible URL.
 */
export async function localImageToDataUrl(relativeUrl: string): Promise<string | null> {
  if (!relativeUrl.startsWith("/")) return null;
  return getStoredFileDataUrl(relativeUrl);
}

function stubObject<T>(schema: z.ZodType<T>): T {
  const jsonSchema = zodToJsonSchemaSafe(schema);
  const stubbed = stubValue(jsonSchema, "示例");
  return stubbed as T;
}

function stubValue(schema: unknown, label: string): unknown {
  if (!schema || typeof schema !== "object") return label;
  const s = schema as Record<string, unknown>;
  if (s.type === "object" && s.properties) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(s.properties as Record<string, unknown>)) {
      out[k] = stubValue(v, k);
    }
    return out;
  }
  if (s.type === "array") {
    const item = stubValue(s.items, label);
    return [item];
  }
  if (s.type === "string") {
    if (s.enum && Array.isArray(s.enum)) return (s.enum as unknown[])[0];
    return label;
  }
  if (s.type === "number") return 1;
  if (s.type === "boolean") return true;
  if (s.anyOf && Array.isArray(s.anyOf)) {
    return stubValue((s.anyOf as unknown[])[0], label);
  }
  return label;
}

function zodToJsonSchemaSafe<T>(schema: z.ZodType<T>): unknown {
  try {
    const mod = require("zod-to-json-schema");
    return mod.default ? mod.default(schema) : mod(schema);
  } catch {
    return { type: "object", properties: {} };
  }
}
