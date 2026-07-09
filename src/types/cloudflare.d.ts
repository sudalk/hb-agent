import type {} from "@cloudflare/workers-types";

declare global {
  interface CloudflareEnv {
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
}

export {};
