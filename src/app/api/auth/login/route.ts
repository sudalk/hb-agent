// POST /api/auth/login — fake login (any username, password = 123456)
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { loginOrRegister } from "@/lib/db/repositories/userRepo";
import { setSession } from "@/lib/auth/session";
import { handler, badRequest } from "@/lib/api/response";

const inputSchema = z.object({
  name: z.string().min(1).max(50),
  password: z.string(),
});

export async function POST(req: NextRequest) {
  return handler(async () => {
    const body = await req.json().then((v) => inputSchema.parse(v));
    const user = await loginOrRegister(body.name, body.password);
    if (!user) {
      throw badRequest("账号或密码错误（密码必须是 123456）");
    }
    await setSession(user.id);
    return NextResponse.json({ ok: true, data: user });
  });
}
