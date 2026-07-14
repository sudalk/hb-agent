// GET/POST /api/admin/allowlist — administrator-only email allowlist management.
import type { NextRequest } from "next/server";
import { z } from "zod";
import { isAdminEmail } from "@/lib/auth/admin";
import { getSession } from "@/lib/auth/session";
import { forbidden, handler, parseBody, unauthorized } from "@/lib/api/response";
import { createEmailAllowlistEntry, listEmailAllowlist } from "@/lib/db/repositories/emailAllowlistRepo";
import { runInBackground } from "@/lib/cloudflare/env";
import { recordOperation } from "@/lib/db/repositories/operationLogRepo";

const createSchema = z.object({
  email: z.string().email().max(254),
  note: z.string().max(200).optional().nullable(),
  enabled: z.boolean().optional(),
});

async function requireAdmin() {
  const user = await getSession();
  if (!user) throw unauthorized();
  if (!isAdminEmail(user.name)) throw forbidden("只有管理员可以配置白名单");
  return user;
}

export async function GET() {
  return handler(async () => {
    await requireAdmin();
    return { entries: await listEmailAllowlist() };
  });
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = await requireAdmin();
    const body = await parseBody(req, createSchema);
    const entry = await createEmailAllowlistEntry(body);
    runInBackground(recordOperation({
      userId: user.id,
      category: "admin",
      action: "allowlist.create",
      resourceType: "email_allowlist",
      resourceId: entry.id,
      status: "success",
    }));
    return entry;
  });
}
