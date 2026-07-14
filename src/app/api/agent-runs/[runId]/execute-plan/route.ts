// POST /api/agent-runs/:runId/execute-plan
//
// Resumes a run after the user confirms the plan.
// Runs Generator + Reviewer, then stops at awaiting_confirmation.
//
// IMPORTANT: This route runs Generator + image generation + Reviewer SYNCHRONOUSLY
// (the HTTP request stays open until the work is done). We deliberately do NOT use
// ctx.waitUntil() here, because Cloudflare caps waitUntil at 30 seconds of wall-clock
// time — image generation alone takes ~35s via the gpt-image-2 relay, so a
// fire-and-forget task would be killed mid-way and the run would stay stuck in
// "executing" forever.
//
// Synchronous is safe because Cloudflare Workers have NO duration limit for HTTP
// requests as long as the client is connected. The frontend's progress polling
// (GET /api/agent-runs/:id every 2s) continues independently, so the UI still
// shows live progress while this request is in flight.

import { NextResponse, type NextRequest } from "next/server";
import { getAgentProfile } from "@/lib/db/repositories/canvasRepo";
import { getAgentRunById, updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { getSelectionSnapshotById } from "@/lib/db/repositories/selectionRepo";
import { getAnnotationById } from "@/lib/db/repositories/annotationRepo";
import { buildAgentContext } from "@/lib/context/builder";
import { executeGeneratorAndReviewer } from "@/lib/agents/runner";
import { handler, notFound, badRequest } from "@/lib/api/response";
import { assertCanvasOwner, requireUser } from "@/lib/auth/ownership";

export async function POST(req: NextRequest, ctx: { params: Promise<{ runId: string }> }) {
  return handler(async () => {
    const user = await requireUser();
    const { runId } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const planOverride = body?.plan; // user may have modified the plan

    const run = await getAgentRunById(runId);
    if (!run) throw notFound("AgentRun");
    await assertCanvasOwner(run.canvas_id, user.id);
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

    // Run synchronously — the runner writes progress to DB at each step so the
    // frontend's polling sees live updates. The runner handles its own errors
    // (sets status='failed' + persists the error), so we just await and return
    // the final run state.
    try {
      await executeGeneratorAndReviewer({
        runId,
        canvasId: run.canvas_id,
        selectionId: run.selection_id,
        agent,
        ctx: builtCtx,
        triggerAnnotation: annotation ?? undefined,
      });
    } catch (err) {
      console.error("[execute-plan] failed:", err);
      // The runner's own catch block already set status=failed, but set it here
      // too as a safety net.
      await updateAgentRun(runId, {
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
        finishedAt: new Date().toISOString(),
      }).catch(() => {});
    }

    const final = await getAgentRunById(runId);
    return NextResponse.json({ ok: true, data: final });
  });
}
