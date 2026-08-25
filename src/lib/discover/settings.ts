import { getCloudflareEnv } from "@/lib/cloudflare/env";

export interface DiscoverEngineSettingMeta {
  key: string;
  envName: string;
  label: string;
  description: string;
  secret: boolean;
  group: "provider";
  placeholder?: string;
}

export const DISCOVER_ENGINE_SETTING_META: DiscoverEngineSettingMeta[] = [
  {
    key: "scrapecreators_api_key",
    envName: "SCRAPECREATORS_API_KEY",
    label: "ScrapeCreators API Key",
    description: "发现模块唯一数据源，支持 TikTok、YouTube、Reddit、Instagram、Pinterest 和 Google 搜索",
    secret: true,
    group: "provider",
    placeholder: "粘贴 ScrapeCreators API Key",
  },
];

// Keep the historical storage prefix so an already-configured key keeps working.
const SETTING_KEY_PREFIX = "trend_engine__";

async function getPrisma() {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function storageKey(key: string): string {
  return `${SETTING_KEY_PREFIX}${key}`;
}

export async function getDiscoverEngineSettings(): Promise<Record<string, string>> {
  const keys = DISCOVER_ENGINE_SETTING_META.map((meta) => storageKey(meta.key));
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
        result[row.key.slice(SETTING_KEY_PREFIX.length)] = row.value;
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

export async function updateDiscoverEngineSettings(input: Record<string, string>): Promise<void> {
  const validKeys = new Set(DISCOVER_ENGINE_SETTING_META.map((meta) => meta.key));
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

export async function getDiscoverApiKey(): Promise<string> {
  const settings = await getDiscoverEngineSettings();
  return (
    settings.scrapecreators_api_key?.trim() ||
    process.env.SCRAPECREATORS_API_KEY?.trim() ||
    ""
  );
}

export function maskSecret(value: string): string {
  if (!value) return "";
  if (value.length <= 6) return "•".repeat(value.length);
  return `${value.slice(0, 3)}${"•".repeat(Math.min(12, value.length - 6))}${value.slice(-3)}`;
}
