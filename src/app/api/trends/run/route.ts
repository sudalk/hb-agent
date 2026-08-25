import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { badRequest, handler, parseBody, serviceUnavailable, unauthorized } from "@/lib/api/response";
import { getCloudflareEnv } from "@/lib/cloudflare/env";
import { runTrendPipeline } from "@/lib/trends/repository";

const inputSchema = z.object({
  mode: z.enum(["topic", "discover"]),
  topic: z.string().max(200).default(""),
  query: z.string().max(200).optional(),
});

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const body = await parseBody(req, inputSchema);
    const topic = (body.topic || body.query || "").trim();
    if (body.mode === "topic" && !topic) {
      throw badRequest("主题研究需要填写话题");
    }
    if (body.mode === "topic" && getCloudflareEnv()) {
      throw serviceUnavailable("深度研究依赖本地 last30days Agent，线上暂不执行；请先使用热点检索。");
    }
    const result = await runTrendPipeline(user.id, body.mode, topic);
    return { queryId: result.queryId, itemCount: result.itemCount };
  });
}
