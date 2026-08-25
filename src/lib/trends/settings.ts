import { getCloudflareEnv } from "@/lib/cloudflare/env";

export interface TrendEngineSettingMeta {
  key: string;
  envName: string;
  label: string;
  description: string;
  secret: boolean;
  group: "x" | "social" | "search" | "engine";
  placeholder?: string;
}

export const TREND_ENGINE_SETTING_META: TrendEngineSettingMeta[] = [
  // X / Twitter
  { key: "xai_api_key", envName: "XAI_API_KEY", label: "xAI API Key", description: "优先使用 xAI X Search，免浏览器 Cookie", secret: true, group: "x" },
  { key: "xquik_api_key", envName: "XQUIK_API_KEY", label: "Xquik API Key", description: "通过 Xquik 中转搜索 X", secret: true, group: "x" },
  { key: "x_auth_token", envName: "AUTH_TOKEN", label: "X Auth Token", description: "x.com 登录 Cookie，可从浏览器提取", secret: true, group: "x" },
  { key: "x_ct0", envName: "CT0", label: "X ct0", description: "x.com 登录 Cookie 的 csrf token", secret: true, group: "x" },

  // Social media
  { key: "scrapecreators_api_key", envName: "SCRAPECREATORS_API_KEY", label: "ScrapeCreators API Key", description: "解锁 TikTok / Instagram / Threads / Pinterest / LinkedIn / YouTube 评论（注册送 10000 次）", secret: true, group: "social" },
  { key: "bsky_handle", envName: "BSKY_HANDLE", label: "Bluesky Handle", description: "Bluesky 账号，配合应用密码使用", secret: false, group: "social", placeholder: "you.bsky.social" },
  { key: "bsky_app_password", envName: "BSKY_APP_PASSWORD", label: "Bluesky 应用密码", description: "在 bsky.app 设置中生成", secret: true, group: "social" },

  // Search / reasoning
  { key: "perplexity_api_key", envName: "PERPLEXITY_API_KEY", label: "Perplexity API Key", description: "Perplexity Agent API / Deep Research", secret: true, group: "search" },
  { key: "openrouter_api_key", envName: "OPENROUTER_API_KEY", label: "OpenRouter API Key", description: "Sonar 模型回退", secret: true, group: "search" },
  { key: "brave_api_key", envName: "BRAVE_API_KEY", label: "Brave Search API Key", description: "Web 搜索，每月 2000 次免费", secret: true, group: "search" },

  // Engine
  { key: "trends_skill_dir", envName: "TRENDS_SKILL_DIR", label: "last30days 项目路径", description: "last30days-skill 仓库在本机的路径", secret: false, group: "engine", placeholder: "/Users/likang/geminicode/xy/last30days-skill" },
  { key: "trends_timeout_ms", envName: "TRENDS_TIMEOUT_MS", label: "研究超时（毫秒）", description: "单次研究的最大等待时间", secret: false, group: "engine", placeholder: "300000" },
  { key: "from_browser", envName: "FROM_BROWSER", label: "X 浏览器 Cookie", description: "填 auto 自动读取本机浏览器 x.com 登录态（Firefox / Safari 免配置）", secret: false, group: "engine", placeholder: "auto" },
];

const SETTING_KEY_PREFIX = "trend_engine__";

function storageKey(key: string): string {
  return `${SETTING_KEY_PREFIX}${key}`;
}

async function getPrisma() {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

export async function getTrendEngineSettings(): Promise<Record<string, string>> {
  const keys = TREND_ENGINE_SETTING_META.map((meta) => storageKey(meta.key));
  const result: Record<string, string> = {};

  const db = getCloudflareEnv()?.DB;
  if (db) {
    try {
      const placeholders = keys.map(() => "?").join(", ");
      const rows = await db
        .prepare(`SELECT key, value FROM "AppSetting" WHERE key IN (${placeholders})`)
        .bind(...keys)
        .all<{ key: string; value: string }>();
      for (const row of rows.results ?? []) {
        const shortKey = row.key.slice(SETTING_KEY_PREFIX.length);
        result[shortKey] = row.value;
      }
      return result;
    } catch (err) {
      if (err instanceof Error && err.message.includes("no such table")) return result;
      throw err;
    }
  }

  const prisma = await getPrisma();
  const rows = await prisma.appSetting.findMany({ where: { key: { in: keys } } });
  for (const row of rows) {
    result[row.key.slice(SETTING_KEY_PREFIX.length)] = row.value;
  }
  return result;
}

export async function updateTrendEngineSettings(input: Record<string, string>): Promise<void> {
  const validKeys = new Set(TREND_ENGINE_SETTING_META.map((meta) => meta.key));
  const entries = Object.entries(input).filter(([key]) => validKeys.has(key));
  const db = getCloudflareEnv()?.DB;
  const timestamp = new Date().toISOString();

  if (db) {
    for (const [key, value] of entries) {
      await db
        .prepare(
          'INSERT INTO "AppSetting" (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt',
        )
        .bind(storageKey(key), value, timestamp)
        .run();
    }
    return;
  }

  const prisma = await getPrisma();
  for (const [key, value] of entries) {
    await prisma.appSetting.upsert({
      where: { key: storageKey(key) },
      create: { key: storageKey(key), value },
      update: { value },
    });
  }
}

export function maskSecret(value: string): string {
  if (!value) return "";
  if (value.length <= 6) return "•".repeat(value.length);
  return `${value.slice(0, 3)}${"•".repeat(Math.min(12, value.length - 6))}${value.slice(-3)}`;
}

export async function buildTrendEngineEnv(): Promise<Record<string, string>> {
  const settings = await getTrendEngineSettings();
  const env: Record<string, string> = {};
  for (const meta of TREND_ENGINE_SETTING_META) {
    const value = settings[meta.key]?.trim();
    if (value) env[meta.envName] = value;
  }
  return env;
}
