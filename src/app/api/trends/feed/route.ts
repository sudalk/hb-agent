import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { handler, unauthorized } from "@/lib/api/response";
import { listTrendFeed } from "@/lib/trends/repository";

export async function GET(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit") ?? "60"), 1), 200);
    return listTrendFeed(user.id, limit);
  });
}
