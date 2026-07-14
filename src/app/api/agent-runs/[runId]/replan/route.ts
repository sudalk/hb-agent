// POST /api/agent-runs/:runId/replan
//
// Re-run Planner with user feedback. Used when the user rejects the plan
// and wants a new plan with their guidance (e.g., "更简单一点" / "加一个支付环节").

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAgentRunById, updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { getAgentProfile } from "@/lib/db/repositories/canvasRepo";
import { getSelectionSnapshotById } from "@/lib/db/repositories/selectionRepo";
import { getAnnotationById } from "@/lib/db/repositories/annotationRepo";
import { buildAgentContext } from "@/lib/context/builder";
import { executeReplan } from "@/lib/agents/runner";
import { handler, notFound, badRequest } from "@/lib/api/response";
import { runInBackground } from "@/lib/cloudflare/env";
import { assertCanvasOwner, requireUser } from "@/lib/auth/ownership";

const inputSchema = z.object({
  feedback: z.string().default(""),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ runId: string }> }) {
  return handler(async () => {
    const user = await requireUser();
    const { runId } = await ctx.params;
    const body = await req.json().then((v) => inputSchema.parse(v));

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

    // Build context (same as original run)
    const builtCtx = await buildAgentContext({
      canvasId: run.canvas_id,
      selectionId: run.selection_id,
      annotationId: run.annotation_id ?? undefined,
      agentId: agent.id,
      agent,
    });

    // Get the previous plan (to feed back to Planner)
    const prevPlan = run.plan;

    // Reset run to planning state + fire-and-forget replan
    await updateAgentRun(runId, {
      status: "planning",
      progress: [],
      steps: [],
      plan: undefined,
    });

    runInBackground(
      executeReplan({
        runId,
        canvasId: run.canvas_id,
        selectionId: run.selection_id,
        agent,
        ctx: builtCtx,
        triggerAnnotation: annotation ?? undefined,
        prevPlan,
        feedback: body.feedback,
      }),
      async (err) => {
        console.error("[replan] failed:", err);
        await updateAgentRun(runId, {
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
          finishedAt: new Date().toISOString(),
        });
      },
    );

    return NextResponse.json({ ok: true, data: { status: "planning" } });
  });
}
