// /api/agent-runs/:runId
//
// GET    — fetch a single run (status, progress, output)
// DELETE — delete a run + its output + objects created from it

import { NextResponse, type NextRequest } from "next/server";
import { getAgentRunById, deleteAgentRunRecord } from "@/lib/db/repositories/agentRunRepo";
import { handler, notFound } from "@/lib/api/response";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ runId: string }> }) {
  return handler(async () => {
    const { runId } = await ctx.params;
    const run = await getAgentRunById(runId);
    if (!run) throw notFound("AgentRun");
    return NextResponse.json({ ok: true, data: run });
  });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ runId: string }> }) {
  return handler(async () => {
    const { runId } = await ctx.params;
    await deleteAgentRunRecord(runId);
    return NextResponse.json({ ok: true, data: null });
  });
}
