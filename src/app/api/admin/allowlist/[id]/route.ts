// PATCH/DELETE /api/admin/allowlist/:id — administrator-only email allowlist management.
import type { NextRequest } from "next/server";
import { z } from "zod";
import { isAdminEmail } from "@/lib/auth/admin";
import { getSession } from "@/lib/auth/session";
import { forbidden, handler, parseBody, unauthorized } from "@/lib/api/response";
import { deleteEmailAllowlistEntry, updateEmailAllowlistEntry } from "@/lib/db/repositories/emailAllowlistRepo";

const updateSchema = z
  .object({
    email: z.string().email().max(254).optional(),
    note: z.string().max(200).optional().nullable(),
    enabled: z.boolean().optional(),
  })
  .refine((value) => value.email !== undefined || value.note !== undefined || value.enabled !== undefined, {
    message: "No fields to update",
  });

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function requireAdmin() {
  const user = await getSession();
  if (!user) throw unauthorized();
  if (!isAdminEmail(user.name)) throw forbidden("只有管理员可以配置白名单");
  return user;
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  return handler(async () => {
    await requireAdmin();
    const { id } = await context.params;
    const body = await parseBody(req, updateSchema);
    return updateEmailAllowlistEntry(id, body);
  });
}

export async function DELETE(_req: NextRequest, context: RouteContext) {
  return handler(async () => {
    await requireAdmin();
    const { id } = await context.params;
    return deleteEmailAllowlistEntry(id);
  });
}
