// POST /api/auth/logout
import { NextResponse } from "next/server";
import { clearSession } from "@/lib/auth/session";
import { handler } from "@/lib/api/response";

export async function POST() {
  return handler(async () => {
    await clearSession();
    return NextResponse.json({ ok: true });
  });
}
