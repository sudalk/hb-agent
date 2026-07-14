import { forbidden, notFound, unauthorized } from "@/lib/api/response";
import { getSession } from "@/lib/auth/session";
import { getCloudflareEnv } from "@/lib/cloudflare/env";

export async function requireUser() {
  const user = await getSession();
  if (!user) throw unauthorized("请先登录");
  return user;
}

export async function assertCanvasOwner(canvasId: string, userId: string): Promise<void> {
  const db = getCloudflareEnv()?.DB;
  let ownerId: string | null = null;
  if (db) {
    const row = await db.prepare('SELECT ownerId FROM "Canvas" WHERE id = ? LIMIT 1').bind(canvasId).first<{ ownerId: string }>();
    ownerId = row?.ownerId ?? null;
  } else {
    const { prisma } = await import("@/lib/db/client");
    const row = await prisma.canvas.findUnique({ where: { id: canvasId }, select: { ownerId: true } });
    ownerId = row?.ownerId ?? null;
  }
  if (!ownerId) throw notFound("Canvas");
  if (ownerId !== userId) throw forbidden("无权访问此画板");
}
