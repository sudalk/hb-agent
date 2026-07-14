// Local filesystem storage for dev (images, files).
// Cloudflare runtime stores the same paths in R2.

import type { R2Bucket } from "@cloudflare/workers-types";
import { getCloudflareEnv } from "@/lib/cloudflare/env";

const UPLOAD_PREFIX = "uploads";

/**
 * Transient Cloudflare R2 error codes that are safe to retry with backoff.
 * @see https://developers.cloudflare.com/r2/api/error-codes/
 */
const TRANSIENT_R2_CODES = new Set([10001, 10043, 10054, 10058]);

/** Error thrown when an R2 operation fails (optionally after retries). */
export class R2StorageError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly retriable: boolean,
  ) {
    super(message);
    this.name = "R2StorageError";
  }
}

function extractR2ErrorCode(message: string): number | null {
  const match = message.match(/\((\d+)\)\s*$/);
  return match ? Number(match[1]) : null;
}

/**
 * Wrap an R2 `put` with exponential backoff for transient errors
 * (10001 InternalError, 10043 ServiceUnavailable, 10054 ClientDisconnect,
 * 10058 TooManyRequests). Cloudflare's R2 docs explicitly recommend
 * "Retry with exponential backoff" for 10043 ServiceUnavailable.
 * `put` is idempotent for a fixed key, so retrying is safe.
 */
async function r2PutWithRetry(
  bucket: R2Bucket,
  key: string,
  bytes: Uint8Array,
  options: Parameters<R2Bucket["put"]>[2],
  maxAttempts = 4,
): Promise<void> {
  let attempt = 0;
  while (true) {
    try {
      await bucket.put(key, bytes, options);
      return;
    } catch (err) {
      attempt += 1;
      const message = err instanceof Error ? err.message : String(err);
      const code = extractR2ErrorCode(message) ?? 0;
      const retriable = TRANSIENT_R2_CODES.has(code);
      if (!retriable || attempt >= maxAttempts) {
        throw new R2StorageError(code, message, retriable);
      }
      // Exponential backoff: 200ms, 400ms, 800ms ...
      await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** (attempt - 1)));
    }
  }
}

export interface StoredFile {
  url: string; // relative URL for serving
  absolutePath?: string;
  size: number;
  mime: string;
}

export async function storeFile(
  bytes: Uint8Array,
  mime: string,
  ext: string,
): Promise<StoredFile> {
  const filename = `${Date.now()}-${await contentHash(bytes)}.${ext}`;
  const key = `${UPLOAD_PREFIX}/${filename}`;
  const cloudflareEnv = getCloudflareEnv();

  if (cloudflareEnv?.UPLOADS) {
    await r2PutWithRetry(cloudflareEnv.UPLOADS, key, bytes, {
      httpMetadata: { contentType: mime },
    });
    return {
      url: `/${key}`,
      size: bytes.byteLength,
      mime,
    };
  }

  const [{ promises: fs }, path] = await Promise.all([
    import("node:fs"),
    import("node:path"),
  ]);
  const dir = path.join(process.cwd(), "public", "uploads");
  await fs.mkdir(dir, { recursive: true });
  const absolutePath = path.join(dir, filename);
  await fs.writeFile(absolutePath, bytes);
  return {
    url: `/uploads/${filename}`,
    absolutePath,
    size: bytes.byteLength,
    mime,
  };
}

/** Download a remote image URL and store it locally. */
export async function storeFileFromUrl(remoteUrl: string): Promise<{ url: string }> {
  const res = await fetch(remoteUrl);
  if (!res.ok) throw new Error(`Failed to fetch image: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const mime = res.headers.get("content-type") ?? "image/png";
  const ext = mimeToExt(mime);
  const stored = await storeFile(bytes, mime, ext);
  return { url: stored.url };
}

/** Decode a base64 image (data URL or raw b64) and store it locally. */
export async function storeFileFromBase64(b64: string, mime: string): Promise<{ url: string }> {
  // Strip data URL prefix if present: "data:image/png;base64,...."
  const cleaned = b64.startsWith("data:") ? b64.split(",")[1] ?? b64 : b64;
  const bytes = Buffer.from(cleaned, "base64");
  const ext = mimeToExt(mime);
  const stored = await storeFile(bytes, mime, ext);
  return { url: stored.url };
}

export async function getStoredFile(relativeUrl: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (!relativeUrl.startsWith("/uploads/")) return null;
  const key = relativeUrl.slice(1);
  const cloudflareEnv = getCloudflareEnv();

  if (cloudflareEnv?.UPLOADS) {
    const object = await cloudflareEnv.UPLOADS.get(key);
    if (!object) return null;
    return {
      bytes: new Uint8Array(await object.arrayBuffer()),
      mime: object.httpMetadata?.contentType ?? "application/octet-stream",
    };
  }

  try {
    const [{ promises: fs }, path] = await Promise.all([
      import("node:fs"),
      import("node:path"),
    ]);
    const abs = path.join(process.cwd(), "public", relativeUrl);
    const bytes = await fs.readFile(abs);
    const ext = path.extname(relativeUrl).slice(1).toLowerCase();
    return {
      bytes: new Uint8Array(bytes),
      mime: ext === "jpg" ? "image/jpeg" : `image/${ext || "png"}`,
    };
  } catch {
    return null;
  }
}

export async function getStoredFileDataUrl(relativeUrl: string): Promise<string | null> {
  const file = await getStoredFile(relativeUrl);
  if (!file) return null;
  const b64 = Buffer.from(file.bytes).toString("base64");
  return `data:${file.mime};base64,${b64}`;
}

function mimeToExt(mime: string): string {
  if (mime.includes("png")) return "png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  if (mime.includes("webp")) return "webp";
  if (mime.includes("gif")) return "gif";
  return "png";
}

async function contentHash(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
