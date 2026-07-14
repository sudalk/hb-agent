// POST /api/agent-runs/:runId/regenerate
//
// Re-run Generator + Reviewer with user feedback. Used when the user rejects
// the generated product and wants a new one with their guidance
// (e.g., "节点太多太复杂" / "加一个异常处理分支").
//
// Runs SYNCHRONOUSLY (not ctx.waitUntil) — image generation can take ~35s which
// exceeds Cloudflare's 30s waitUntil cap. The HTTP request has no duration
// limit while the client is connected; frontend polling shows live progress.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAgentRunById, updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { getAgentProfile } from "@/lib/db/repositories/canvasRepo";
import { getSelectionSnapshotById } from "@/lib/db/repositories/selectionRepo";
import { getAnnotationById } from "@/lib/db/repositories/annotationRepo";
import { buildAgentContext } from "@/lib/context/builder";
import { executeRegenerate } from "@/lib/agents/runner";
import { handler, notFound, badRequest } from "@/lib/api/response";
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
    if (run.status !== "awaiting_confirmation") {
      throw badRequest(`Run status is ${run.status}, expected awaiting_confirmation`);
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

    // Reset to executing
    await updateAgentRun(runId, {
      status: "executing",
      progress: [],
    });

    // Run synchronously — the runner writes progress to DB at each step.
    try {
      await executeRegenerate({
        runId,
        canvasId: run.canvas_id,
        selectionId: run.selection_id,
        agent,
        ctx: builtCtx,
        triggerAnnotation: annotation ?? undefined,
        prevPlan: run.plan,
        feedback: body.feedback,
      });
    } catch (err) {
      console.error("[regenerate] failed:", err);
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
