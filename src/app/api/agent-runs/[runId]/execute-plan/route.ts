// POST /api/agent-runs/:runId/execute-plan
//
// Resumes a run after the user confirms the plan.
// Runs Generator + Reviewer, then stops at awaiting_confirmation.

import { NextResponse, type NextRequest } from "next/server";
import { getAgentProfile } from "@/lib/db/repositories/canvasRepo";
import { getAgentRunById, updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { getSelectionSnapshotById } from "@/lib/db/repositories/selectionRepo";
import { getAnnotationById } from "@/lib/db/repositories/annotationRepo";
import { buildAgentContext } from "@/lib/context/builder";
import { executeGeneratorAndReviewer } from "@/lib/agents/runner";
import { handler, notFound, badRequest } from "@/lib/api/response";
import { runInBackground } from "@/lib/cloudflare/env";

export async function POST(req: NextRequest, ctx: { params: Promise<{ runId: string }> }) {
  return handler(async () => {
    const { runId } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const planOverride = body?.plan; // user may have modified the plan

    const run = await getAgentRunById(runId);
    if (!run) throw notFound("AgentRun");
    if (run.status !== "awaiting_plan_confirmation") {
      throw badRequest(`Run status is ${run.status}, expected awaiting_plan_confirmation`);
    }

    const agent = await getAgentProfile(run.agent_id);
    if (!agent) throw notFound("Agent");

    const selection = await getSelectionSnapshotById(run.selection_id);
    if (!selection) throw notFound("SelectionSnapshot");

    let annotation = null;
    if (run.annotation_id) {
      annotation = await getAnnotationById(run.annotation_id);
    }

    // If user modified the plan, persist it
    if (planOverride) {
      await updateAgentRun(runId, { plan: planOverride });
    }

    // Build context (same as original run)
    const builtCtx = await buildAgentContext({
      canvasId: run.canvas_id,
      selectionId: run.selection_id,
      annotationId: run.annotation_id ?? undefined,
      agentId: agent.id,
      agent,
    });

    // Fire-and-forget Generator + Reviewer (registered with ctx.waitUntil on
    // Cloudflare so it survives the HTTP response).
    runInBackground(
      executeGeneratorAndReviewer({
        runId,
        canvasId: run.canvas_id,
        selectionId: run.selection_id,
        agent,
        ctx: builtCtx,
        triggerAnnotation: annotation ?? undefined,
      }),
      async (err) => {
        console.error("[execute-plan] failed:", err);
        await updateAgentRun(runId, {
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
          finishedAt: new Date().toISOString(),
        });
      },
    );

    return NextResponse.json({ ok: true, data: { status: "executing" } });
  });
}
