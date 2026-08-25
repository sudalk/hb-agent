import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { ApiError, handler, unauthorized } from "@/lib/api/response";
import { fetchDiscover } from "@/lib/discover/adapters";
import { getDiscoverApiKey } from "@/lib/discover/settings";
import { DISCOVER_PLATFORMS } from "@/lib/discover/types";

const querySchema = z.object({
  platform: z.enum(["overview", ...DISCOVER_PLATFORMS]).default("overview"),
  mode: z.enum(["trending", "search"]).default("trending"),
  query: z.string().trim().max(200).optional(),
  cursor: z.string().trim().max(2000).optional(),
});

export async function GET(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");

    const params = querySchema.parse(Object.fromEntries(req.nextUrl.searchParams.entries()));
    if (params.mode === "search" && params.platform !== "overview" && !params.query) {
      throw new ApiError("bad_request", "搜索前请先输入关键词", 400);
    }

    const apiKey = await getDiscoverApiKey();
    if (!apiKey) {
      throw new ApiError(
        "discover_not_configured",
        "未配置 ScrapeCreators API Key，请在后台「发现引擎」中配置后刷新重试",
        503,
      );
    }

    try {
      return await fetchDiscover(params, apiKey);
    } catch (err) {
      const message = err instanceof Error ? err.message : "发现模块请求失败";
      throw new ApiError("discover_failed", message, 502);
    }
  });
}
