import { getCloudflareEnv } from "@/lib/cloudflare/env";
import type { AgentProfile } from "@/lib/dsl/types";

export const MODEL_SETTING_KEYS = [
  "default_chat_model",
  "default_image_model",
  "planner_model",
  "generator_model",
  "reviewer_model",
  "vision_model",
] as const;

export type ModelSettingKey = (typeof MODEL_SETTING_KEYS)[number];

export interface ModelSettings {
  default_chat_model: string;
  default_image_model: string;
  planner_model: string;
  generator_model: string;
  reviewer_model: string;
  vision_model: string;
}

export interface ModelSettingRow {
  key: ModelSettingKey;
  value: string;
  updatedAt: string;
}

export const DEFAULT_MODEL_SETTINGS: ModelSettings = {
  default_chat_model: "gpt-5.5",
  default_image_model: "gpt-image-2,seedream-5-lite",
  planner_model: "gpt-5.4",
  generator_model: "gpt-5.4",
  reviewer_model: "gpt-5.4",
  vision_model: "gpt-5.4",
};

const ROLE_TO_MODEL_KEY: Record<string, ModelSettingKey> = {
  planner: "planner_model",
  generator: "generator_model",
  reviewer: "reviewer_model",
};

function isModelSettingKey(key: string): key is ModelSettingKey {
  return (MODEL_SETTING_KEYS as readonly string[]).includes(key);
}

function nowIso(): string {
  return new Date().toISOString();
}

async function getPrisma() {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function emptyToDefault(key: ModelSettingKey, value: string | undefined | null): string {
  const trimmed = value?.trim();
  return trimmed || DEFAULT_MODEL_SETTINGS[key];
}

export async function getModelSettings(): Promise<ModelSettings> {
  const settings: ModelSettings = { ...DEFAULT_MODEL_SETTINGS };
  const db = getCloudflareEnv()?.DB;

  if (db) {
    try {
      const result = await db
        .prepare('SELECT key, value FROM "AppSetting" WHERE key IN (?, ?, ?, ?, ?, ?)')
        .bind(...MODEL_SETTING_KEYS)
        .all<{ key: string; value: string }>();
      for (const row of result.results ?? []) {
        if (isModelSettingKey(row.key)) settings[row.key] = emptyToDefault(row.key, row.value);
      }
      return settings;
    } catch (err) {
      if (err instanceof Error && err.message.includes("no such table")) return settings;
      throw err;
    }
  }

  const prisma = await getPrisma();
  const rows = await prisma.appSetting.findMany({
    where: { key: { in: [...MODEL_SETTING_KEYS] } },
  });
  for (const row of rows) {
    if (isModelSettingKey(row.key)) settings[row.key] = emptyToDefault(row.key, row.value);
  }
  return settings;
}

export async function listModelSettingRows(): Promise<ModelSettingRow[]> {
  const settings = await getModelSettings();
  const updatedAtByKey = new Map<ModelSettingKey, string>();
  const db = getCloudflareEnv()?.DB;

  if (db) {
    try {
      const result = await db
        .prepare('SELECT key, updatedAt FROM "AppSetting" WHERE key IN (?, ?, ?, ?, ?, ?)')
        .bind(...MODEL_SETTING_KEYS)
        .all<{ key: string; updatedAt: string }>();
      for (const row of result.results ?? []) {
        if (isModelSettingKey(row.key)) updatedAtByKey.set(row.key, row.updatedAt);
      }
    } catch (err) {
      if (!(err instanceof Error && err.message.includes("no such table"))) throw err;
    }
  } else {
    const prisma = await getPrisma();
    const rows = await prisma.appSetting.findMany({
      where: { key: { in: [...MODEL_SETTING_KEYS] } },
      select: { key: true, updatedAt: true },
    });
    for (const row of rows) {
      if (isModelSettingKey(row.key)) updatedAtByKey.set(row.key, row.updatedAt.toISOString());
    }
  }

  return MODEL_SETTING_KEYS.map((key) => ({
    key,
    value: settings[key],
    updatedAt: updatedAtByKey.get(key) ?? "",
  }));
}

export async function updateModelSettings(input: Partial<Record<ModelSettingKey, string>>): Promise<ModelSettings> {
  const entries = Object.entries(input).filter(([key]) => isModelSettingKey(key)) as Array<[ModelSettingKey, string]>;
  const db = getCloudflareEnv()?.DB;
  const timestamp = nowIso();

  if (db) {
    for (const [key, rawValue] of entries) {
      const value = emptyToDefault(key, rawValue);
      await db
        .prepare(
          'INSERT INTO "AppSetting" (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt',
        )
        .bind(key, value, timestamp)
        .run();
    }
    return getModelSettings();
  }

  const prisma = await getPrisma();
  for (const [key, rawValue] of entries) {
    const value = emptyToDefault(key, rawValue);
    await prisma.appSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }
  return getModelSettings();
}

export async function getDefaultChatModelSetting(): Promise<string> {
  return (await getModelSettings()).default_chat_model;
}

export async function getDefaultImageModelSetting(): Promise<string> {
  return (await getModelSettings()).default_image_model;
}

export async function getVisionModelSetting(): Promise<string> {
  return (await getModelSettings()).vision_model;
}

export async function withConfiguredModel(agent: AgentProfile): Promise<AgentProfile> {
  const key = ROLE_TO_MODEL_KEY[agent.role];
  if (!key) return agent;
  const settings = await getModelSettings();
  return { ...agent, model: settings[key] };
}
