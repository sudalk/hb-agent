// POST /api/auth/login — legacy password login disabled.
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handler, badRequest } from "@/lib/api/response";

const inputSchema = z.object({
  name: z.string().min(1).max(50),
  password: z.string(),
});

export async function POST(req: NextRequest) {
  return handler(async () => {
    await req.json().then((v) => inputSchema.parse(v));
    throw badRequest("请使用邮箱验证码登录");
  });
}
