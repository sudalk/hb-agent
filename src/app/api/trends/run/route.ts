import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { badRequest, handler, parseBody, unauthorized } from "@/lib/api/response";
import { runTrendPipeline } from "@/lib/trends/repository";

const inputSchema = z.object({
  mode: z.enum(["topic", "discover"]),
  topic: z.string().max(200).default(""),
});

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const body = await parseBody(req, inputSchema);
    if (body.mode === "topic" && !body.topic.trim()) {
      throw badRequest("主题研究需要填写话题");
    }
    const result = await runTrendPipeline(user.id, body.mode, body.topic);
    return { queryId: result.queryId, itemCount: result.itemCount };
  });
}
