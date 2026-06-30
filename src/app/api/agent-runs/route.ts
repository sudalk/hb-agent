// POST /api/agent-runs
//
// Creates an AgentRun and immediately starts execution (one-step flow).
// No more "understanding confirmation" phase — the agent generates directly.
//
// Body: { canvasId, agentId, selectionId, annotationId? }
// Returns: the AgentRun with status='running' (execution happens async).

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAgentProfile } from "@/lib/db/repositories/canvasRepo";
import { createAgentRunRecord, updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { getSelectionSnapshotById } from "@/lib/db/repositories/selectionRepo";
import { getAnnotationById } from "@/lib/db/repositories/annotationRepo";
import { buildAgentContext } from "@/lib/context/builder";
import { executeAgentRun } from "@/lib/agents/runner";
import { genAgentRunId } from "@/lib/dsl/ids";
import { handler, parseBody, notFound, badRequest } from "@/lib/api/response";
import { runInBackground } from "@/lib/cloudflare/env";

const createSchema = z.object({
  canvasId: z.string(),
  agentId: z.string(),
  selectionId: z.string(),
  annotationId: z.string().optional(),
  mode: z.enum(["text", "diagram", "image"]).optional(),
});

export async function POST(req: NextRequest) {
  return handler(async () => {
    const body = await parseBody(req, createSchema);

    // Validate agent
    const agent = await getAgentProfile(body.agentId);
    if (!agent) throw notFound("Agent");

    // Validate selection exists
    const selection = await getSelectionSnapshotById(body.selectionId);
    if (!selection) throw notFound("SelectionSnapshot");
    if (selection.canvas_id !== body.canvasId) {
      throw badRequest("Selection does not belong to this canvas");
    }

    // Validate annotation (if provided)
    let annotation: Awaited<ReturnType<typeof getAnnotationById>> = null;
    if (body.annotationId) {
      annotation = await getAnnotationById(body.annotationId);
      if (!annotation) throw notFound("Annotation");
    }

    // 1. Create the run record (status: running immediately)
    const runId = genAgentRunId();
    const run = await createAgentRunRecord({
      id: runId,
      canvasId: body.canvasId,
      agentId: agent.id,
      selectionId: body.selectionId,
      annotationId: body.annotationId,
    });

    // 2. Build context (from the frozen snapshot)
    const ctx = await buildAgentContext({
      canvasId: body.canvasId,
      selectionId: body.selectionId,
      annotationId: body.annotationId,
      agentId: agent.id,
      agent,
    });

    // 3. Fire-and-forget execution — BUT skip if this is an annotated image edit
    //    (the /image-edit API will handle it separately)
    const hasSelectedImage = ctx.selection.objects.some((o) => o.content.kind === "image");
    const isAnnotatedImageEdit = body.mode === "image" && hasSelectedImage;

    if (!isAnnotatedImageEdit) {
      runInBackground(
        executeAgentRun({
          runId,
          agent,
          ctx,
          triggerAnnotation: annotation ?? undefined,
          canvasId: body.canvasId,
          selectionId: body.selectionId,
          mode: body.mode,
        }),
        async (err) => {
          console.error("[agent-run] execution failed:", err);
          await updateAgentRun(runId, {
            status: "failed",
            error: err instanceof Error ? err.message : String(err),
            finishedAt: new Date().toISOString(),
          });
        },
      );
    }

    return NextResponse.json({ ok: true, data: run });
  });
}
