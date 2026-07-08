// GET /api/auth/me — current session user
import { NextResponse } from "next/server";
import { isAdminEmail } from "@/lib/auth/admin";
import { getSession } from "@/lib/auth/session";
import { handler } from "@/lib/api/response";

export async function GET() {
  return handler(async () => {
    const user = await getSession();
    return NextResponse.json({
      ok: true,
      data: user ? { ...user, isAdmin: isAdminEmail(user.name) } : null,
    });
  });
}
