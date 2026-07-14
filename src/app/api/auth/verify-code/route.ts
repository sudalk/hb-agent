// POST /api/auth/verify-code — verify a one-time code and create a session.
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handler, badRequest, forbidden, unauthorized } from "@/lib/api/response";
import { isEmailAllowed, normalizeEmail } from "@/lib/auth/email";
import { consumeVerification } from "@/lib/db/repositories/emailVerificationRepo";
import { loginOrRegisterEmail } from "@/lib/db/repositories/userRepo";
import { setSession } from "@/lib/auth/session";

const inputSchema = z.object({
  email: z.string().email().max(254),
  code: z.string().regex(/^\d{6}$/),
});

function verificationErrorMessage(reason: "missing" | "expired" | "too_many_attempts" | "invalid"): string {
  switch (reason) {
    case "missing":
      return "请先获取验证码";
    case "expired":
      return "验证码已过期，请重新获取";
    case "too_many_attempts":
      return "验证码错误次数过多，请重新获取";
    case "invalid":
      return "验证码不正确";
  }
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    const body = inputSchema.parse(await req.json());
    const email = normalizeEmail(body.email);
    if (!(await isEmailAllowed(email))) {
      throw forbidden("当前邮箱不在内测白名单中");
    }

    const verification = await consumeVerification(email, body.code);
    if (!verification.ok) {
      throw badRequest(verificationErrorMessage(verification.reason));
    }

    const user = await loginOrRegisterEmail(email);
    if (!user) {
      throw unauthorized("无法创建登录会话");
    }
    await setSession(user.id);

    return user;
  });
}
