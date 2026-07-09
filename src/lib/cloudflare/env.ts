import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { D1Database, R2Bucket, ExecutionContext } from "@cloudflare/workers-types";

export interface HbCloudflareEnv extends CloudflareEnv {
  DB?: D1Database;
  UPLOADS?: R2Bucket;
  APP_BASE_URL?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  CF_ACCESS_TRUST_EMAIL_HEADER?: string;
  RESEND_API_KEY?: string;
  OCR_API_KEY?: string;
  ZHIPU_OCR_API_KEY?: string;
  GLM_OCR_API_KEY?: string;
  ZHIPU_API_KEY?: string;
  BIGMODEL_OCR_API_KEY?: string;
  BIGMODEL_API_KEY?: string;
  ZAI_API_KEY?: string;
  ZHIPU_OCR_BASE_URL?: string;
  OCR_TIMEOUT_MS?: string;
  AUTH_EMAIL_FROM?: string;
  AUTH_EMAIL_ALLOWLIST?: string;
  AUTH_ADMIN_EMAILS?: string;
  AUTH_SECRET?: string;
}

export function getCloudflareEnv(): HbCloudflareEnv | null {
  try {
    return getCloudflareContext({ async: false }).env as HbCloudflareEnv;
  } catch {
    return null;
  }
}

export function isCloudflareRuntime(): boolean {
  return getCloudflareEnv() !== null;
}

/**
 * Run a fire-and-forget background task so it survives the HTTP response.
 *
 * On Cloudflare Workers, once a route returns its Response, any promise that
 * was *not* registered with `ctx.waitUntil()` is eligible to be killed — which
 * means long-running LLM calls started with `void doWork()` silently die and
 * the AgentRun stays stuck in "planning" forever (the "卡住一直思考" symptom).
 *
 * This helper registers the promise with `ctx.waitUntil()` when running on
 * Cloudflare, and falls back to a plain `void` on Node.js (where the event
 * loop keeps the promise alive naturally).
 *
 * Errors are funneled into `onError` so the caller can persist a `failed`
 * status to the DB instead of leaving the run hanging.
 */
export function runInBackground<T>(
  task: Promise<T>,
  onError?: (err: unknown) => void | Promise<void>,
): void {
  let ctx: ExecutionContext | null = null;
  try {
    ctx = getCloudflareContext({ async: false }).ctx;
  } catch {
    ctx = null;
  }

  const guarded = task.catch(async (err) => {
    if (onError) await onError(err);
    else console.error("[runInBackground] task failed:", err instanceof Error ? err.message : String(err));
  });

  if (ctx && typeof ctx.waitUntil === "function") {
    // Cloudflare Workers — keep the work alive after the response.
    ctx.waitUntil(guarded);
  }
  // On Node.js (local dev) the guarded promise runs on its own; nothing more
  // to do. Swallow the "floating promise" — we already handle errors above.
}
