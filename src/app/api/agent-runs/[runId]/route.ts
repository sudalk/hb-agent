// /api/agent-runs/:runId
//
// GET    — fetch a single run (status, progress, output)
// DELETE — delete a run + its output + objects created from it

import { NextResponse, type NextRequest } from "next/server";
import { getAgentRunById, deleteAgentRunRecord } from "@/lib/db/repositories/agentRunRepo";
import { handler, notFound } from "@/lib/api/response";
import { assertCanvasOwner, requireUser } from "@/lib/auth/ownership";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ runId: string }> }) {
  return handler(async () => {
    const user = await requireUser();
    const { runId } = await ctx.params;
    const run = await getAgentRunById(runId);
    if (!run) throw notFound("AgentRun");
    await assertCanvasOwner(run.canvas_id, user.id);
    return NextResponse.json({ ok: true, data: run });
  });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ runId: string }> }) {
  return handler(async () => {
    const user = await requireUser();
    const { runId } = await ctx.params;
    const run = await getAgentRunById(runId);
    if (!run) throw notFound("AgentRun");
    await assertCanvasOwner(run.canvas_id, user.id);
    await deleteAgentRunRecord(runId);
    return NextResponse.json({ ok: true, data: null });
  });
}
