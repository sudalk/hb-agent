import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { D1Database, R2Bucket } from "@cloudflare/workers-types";

export interface HbCloudflareEnv extends CloudflareEnv {
  DB?: D1Database;
  UPLOADS?: R2Bucket;
  APP_BASE_URL?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  CF_ACCESS_TRUST_EMAIL_HEADER?: string;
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
