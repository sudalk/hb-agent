import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { handler, parseBody, unauthorized } from "@/lib/api/response";
import { createTrendSubscription, listTrendSubscriptions } from "@/lib/trends/repository";

const inputSchema = z.object({
  topic: z.string().min(1).max(200),
  mode: z.enum(["topic", "discover"]).default("topic"),
});

export async function GET() {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    return listTrendSubscriptions(user.id);
  });
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const body = await parseBody(req, inputSchema);
    return createTrendSubscription(user.id, body.topic, body.mode);
  });
}
