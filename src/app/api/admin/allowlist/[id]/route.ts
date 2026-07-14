// PATCH/DELETE /api/admin/allowlist/:id — administrator-only email allowlist management.
import type { NextRequest } from "next/server";
import { z } from "zod";
import { isAdminEmail } from "@/lib/auth/admin";
import { getSession } from "@/lib/auth/session";
import { forbidden, handler, parseBody, unauthorized } from "@/lib/api/response";
import { deleteEmailAllowlistEntry, updateEmailAllowlistEntry } from "@/lib/db/repositories/emailAllowlistRepo";
import { runInBackground } from "@/lib/cloudflare/env";
import { recordOperation } from "@/lib/db/repositories/operationLogRepo";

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
    const user = await requireAdmin();
    const { id } = await context.params;
    const body = await parseBody(req, updateSchema);
    const entry = await updateEmailAllowlistEntry(id, body);
    runInBackground(recordOperation({
      userId: user.id,
      category: "admin",
      action: "allowlist.update",
      resourceType: "email_allowlist",
      resourceId: id,
      status: "success",
      metadata: { changedKeys: Object.keys(body) },
    }));
    return entry;
  });
}

export async function DELETE(_req: NextRequest, context: RouteContext) {
  return handler(async () => {
    const user = await requireAdmin();
    const { id } = await context.params;
    const result = await deleteEmailAllowlistEntry(id);
    runInBackground(recordOperation({
      userId: user.id,
      category: "admin",
      action: "allowlist.delete",
      resourceType: "email_allowlist",
      resourceId: id,
      status: "success",
    }));
    return result;
  });
}
