// GET /api/agents/:agentId — get a single agent profile

import { NextResponse, type NextRequest } from "next/server";
import { getAgentProfile } from "@/lib/db/repositories/canvasRepo";
import { handler, notFound } from "@/lib/api/response";

type Params = { params: Promise<{ agentId: string }> };

export async function GET(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { agentId } = await ctx.params;
    const agent = await getAgentProfile(agentId);
    if (!agent) throw notFound("Agent");
    return NextResponse.json({ ok: true, data: agent });
  });
}
