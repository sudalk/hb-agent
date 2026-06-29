// GET /api/agents — list all agent profiles

import { NextResponse } from "next/server";
import { listAgentProfiles } from "@/lib/db/repositories/canvasRepo";
import { handler } from "@/lib/api/response";

export async function GET() {
  return handler(async () => {
    const agents = await listAgentProfiles();
    return NextResponse.json({ ok: true, data: agents });
  });
}
