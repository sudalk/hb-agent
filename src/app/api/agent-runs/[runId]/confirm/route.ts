// POST /api/agent-runs/[runId]/confirm
//
// In the new one-step flow, runs execute immediately on creation (no
// understanding confirmation phase). This endpoint is kept for backward
// compatibility but is effectively a no-op — it just returns the run.

import { NextResponse, type NextRequest } from "next/server";
import { getAgentRunById } from "@/lib/db/repositories/agentRunRepo";
import { handler, notFound } from "@/lib/api/response";

export async function POST(_req: NextRequest, { params }: { params: Promise<{ runId: string }> }) {
  return handler(async () => {
    const { runId } = await params;
    const run = await getAgentRunById(runId);
    if (!run) throw notFound("AgentRun");
    // No-op: execution already started on creation. Just return current state.
    return NextResponse.json({ ok: true, data: run });
  });
}
