// GET/PATCH /api/admin/model-settings — administrator-only runtime model settings.
import type { NextRequest } from "next/server";
import { z } from "zod";
import { isAdminEmail } from "@/lib/auth/admin";
import { getSession } from "@/lib/auth/session";
import { forbidden, handler, parseBody, unauthorized } from "@/lib/api/response";
import {
  listModelSettingRows,
  MODEL_SETTING_KEYS,
  updateModelSettings,
} from "@/lib/db/repositories/appSettingRepo";

const modelSettingsSchema = z.object(
  Object.fromEntries(MODEL_SETTING_KEYS.map((key) => [key, z.string().trim().min(1).max(80).optional()])),
);

async function requireAdmin() {
  const user = await getSession();
  if (!user) throw unauthorized();
  if (!isAdminEmail(user.name)) throw forbidden("只有管理员可以配置模型");
  return user;
}

export async function GET() {
  return handler(async () => {
    await requireAdmin();
    return { settings: await listModelSettingRows() };
  });
}

export async function PATCH(req: NextRequest) {
  return handler(async () => {
    await requireAdmin();
    const body = await parseBody(req, modelSettingsSchema);
    return { settings: await updateModelSettings(body) };
  });
}
