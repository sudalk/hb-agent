// POST /api/agent-runs/:runId/cancel — cancel a pending/running agent run

import { NextResponse, type NextRequest } from "next/server";
import { getAgentRunById, updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { handler, notFound, conflict } from "@/lib/api/response";
import { assertCanvasOwner, requireUser } from "@/lib/auth/ownership";

type Params = { params: Promise<{ runId: string }> };

export async function POST(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const user = await requireUser();
    const { runId } = await ctx.params;
    const run = await getAgentRunById(runId);
    if (!run) throw notFound("AgentRun");
    await assertCanvasOwner(run.canvas_id, user.id);
    if (run.status === "succeeded" || run.status === "failed" || run.status === "cancelled") {
      throw conflict(`Run already finished with status: ${run.status}`);
    }
    const updated = await updateAgentRun(runId, {
      status: "cancelled",
      finishedAt: new Date().toISOString(),
    });
    return NextResponse.json({ ok: true, data: updated });
  });
}
