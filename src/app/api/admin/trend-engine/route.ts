// GET/PATCH /api/admin/trend-engine — administrator-only last30days engine configuration.
import type { NextRequest } from "next/server";
import { z } from "zod";
import { isAdminEmail } from "@/lib/auth/admin";
import { getSession } from "@/lib/auth/session";
import { forbidden, handler, parseBody, unauthorized } from "@/lib/api/response";
import { runInBackground } from "@/lib/cloudflare/env";
import { recordOperation } from "@/lib/db/repositories/operationLogRepo";
import {
  TREND_ENGINE_SETTING_META,
  getTrendEngineSettings,
  maskSecret,
  updateTrendEngineSettings,
} from "@/lib/trends/settings";

const settingsSchema = z.object(
  Object.fromEntries(
    TREND_ENGINE_SETTING_META.map((meta) => [meta.key, z.string().max(2000).optional()]),
  ),
);

async function requireAdmin() {
  const user = await getSession();
  if (!user) throw unauthorized();
  if (!isAdminEmail(user.name)) throw forbidden("只有管理员可以配置热点引擎");
  return user;
}

function renderSettings(values: Record<string, string>) {
  return TREND_ENGINE_SETTING_META.map((meta) => {
    const value = values[meta.key] ?? "";
    return {
      key: meta.key,
      envName: meta.envName,
      label: meta.label,
      description: meta.description,
      group: meta.group,
      secret: meta.secret,
      placeholder: meta.placeholder ?? "",
      configured: Boolean(value.trim()),
      display: meta.secret ? maskSecret(value) : value,
    };
  });
}

export async function GET() {
  return handler(async () => {
    await requireAdmin();
    return { settings: renderSettings(await getTrendEngineSettings()) };
  });
}

export async function PATCH(req: NextRequest) {
  return handler(async () => {
    const user = await requireAdmin();
    const body = await parseBody(req, settingsSchema);
    const entries = Object.fromEntries(
      Object.entries(body).filter(([, value]) => value !== undefined) as Array<[string, string]>,
    );
    await updateTrendEngineSettings(entries);
    runInBackground(recordOperation({
      userId: user.id,
      category: "admin",
      action: "trend_engine.update",
      resourceType: "trend_engine_settings",
      status: "success",
      metadata: { changedKeys: Object.keys(entries) },
    }));
    return { settings: renderSettings(await getTrendEngineSettings()) };
  });
}
