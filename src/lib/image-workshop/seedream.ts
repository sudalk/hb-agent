import { getCloudflareEnv } from "@/lib/cloudflare/env";
import { getStoredFileDataUrl, storeFileFromBase64, storeFileFromUrl } from "@/lib/storage/fileStorage";
import { getSeedreamModel } from "@/lib/image-workshop/models";
import type { ImageWorkshopGenerateInput } from "@/lib/image-workshop/types";

const ARK_BASE_URL = "https://ark.cn-beijing.volces.com/api/v3";
const SEEDREAM_TIMEOUT_MS = Number(envValue("SEEDREAM_TIMEOUT_MS") ?? "300000");

interface SeedreamImageData {
  url?: string;
  b64_json?: string;
  size?: string;
}

interface SeedreamResponse {
  data?: SeedreamImageData[];
  error?: {
    code?: string;
    message?: string;
  };
}

function envValue(name: string): string | undefined {
  const cloudflareEnv = getCloudflareEnv() as Record<string, string | undefined> | null;
  return process.env[name] ?? cloudflareEnv?.[name];
}

function getArkApiKey(): string {
  return (
    envValue("ARK_API_KEY") ||
    envValue("VOLCENGINE_ARK_API_KEY") ||
    envValue("SEEDREAM_API_KEY") ||
    ""
  );
}

function resolveSeedreamEndpoint(modelId: string): string {
  const model = getSeedreamModel(modelId);
  return envValue(model.endpointEnv) || modelId;
}

function timeoutSignal(): AbortSignal | undefined {
  if (!Number.isFinite(SEEDREAM_TIMEOUT_MS) || SEEDREAM_TIMEOUT_MS <= 0) return undefined;
  return AbortSignal.timeout(SEEDREAM_TIMEOUT_MS);
}

async function resolveInputImageForSeedream(url: string): Promise<string> {
  if (!url.startsWith("/uploads/")) return url;
  const dataUrl = await getStoredFileDataUrl(url);
  if (!dataUrl) throw new Error(`找不到参考图：${url}`);
  return dataUrl;
}

export async function generateSeedreamImages(input: ImageWorkshopGenerateInput): Promise<{
  storedUrls: string[];
  remoteSizes: string[];
  rawCount: number;
}> {
  const apiKey = getArkApiKey();
  if (!apiKey) {
    throw new Error("Seedream API key not configured (set ARK_API_KEY)");
  }

  const modelConfig = getSeedreamModel(input.model);
  const endpointModel = resolveSeedreamEndpoint(input.model);
  const images = await Promise.all(input.inputImageUrls.map(resolveInputImageForSeedream));
  const body: Record<string, unknown> = {
    model: endpointModel,
    prompt: input.prompt,
    size: input.size,
    response_format: "url",
    watermark: input.watermark,
    stream: false,
  };

  if (images.length === 1) body.image = images[0];
  if (images.length > 1) body.image = images;
  if (modelConfig.outputFormats.length > 1) body.output_format = input.outputFormat;

  if (input.mode === "image_series") {
    body.sequential_image_generation = "auto";
    body.sequential_image_generation_options = { max_images: input.maxImages ?? 4 };
  } else {
    body.sequential_image_generation = "disabled";
  }

  if (modelConfig.supportsFastMode && input.optimizeMode === "fast") {
    body.optimize_prompt_options = { mode: "fast" };
  }

  const resp = await fetch(`${ARK_BASE_URL}/images/generations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: timeoutSignal(),
  });

  const text = await resp.text();
  let json: SeedreamResponse;
  try {
    json = JSON.parse(text) as SeedreamResponse;
  } catch {
    throw new Error(`Seedream API returned non-JSON response: HTTP ${resp.status}`);
  }

  if (!resp.ok || json.error) {
    const message = json.error?.message || `Seedream API HTTP ${resp.status}`;
    throw new Error(message);
  }

  const outputs = json.data ?? [];
  if (outputs.length === 0) throw new Error("Seedream API did not return images");

  const storedUrls: string[] = [];
  for (const image of outputs) {
    if (image.url) {
      const stored = await storeFileFromUrl(image.url);
      storedUrls.push(stored.url);
      continue;
    }
    if (image.b64_json) {
      const mime = input.outputFormat === "jpeg" ? "image/jpeg" : "image/png";
      const stored = await storeFileFromBase64(image.b64_json, mime);
      storedUrls.push(stored.url);
      continue;
    }
  }

  if (storedUrls.length === 0) throw new Error("Seedream images could not be stored");
  return {
    storedUrls,
    remoteSizes: outputs.map((image) => image.size).filter((size): size is string => Boolean(size)),
    rawCount: outputs.length,
  };
}
