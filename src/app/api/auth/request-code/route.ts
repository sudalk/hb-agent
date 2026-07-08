// POST /api/auth/request-code — send a one-time login code to an allowed email.
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handler, badRequest, forbidden } from "@/lib/api/response";
import { createVerificationCode, isEmailAllowed, normalizeEmail, sendLoginCodeEmail } from "@/lib/auth/email";
import { createVerification, hasRecentVerification } from "@/lib/db/repositories/emailVerificationRepo";

const inputSchema = z.object({
  email: z.string().email().max(254),
});

export async function POST(req: NextRequest) {
  return handler(async () => {
    const body = inputSchema.parse(await req.json());
    const email = normalizeEmail(body.email);
    if (!(await isEmailAllowed(email))) {
      throw forbidden("当前邮箱不在内测白名单中");
    }

    if (await hasRecentVerification(email)) {
      throw badRequest("验证码刚刚已发送，请稍后再试");
    }

    const code = createVerificationCode();
    await createVerification(email, code);
    await sendLoginCodeEmail(email, code);

    return { sent: true, expiresInSeconds: 600 };
  });
}
