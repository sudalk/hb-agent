// POST /api/annotations/:annotationId/run
//
// Convenience endpoint: create an AgentRun directly from an annotation.
// The caller provides an agentId; we auto-build a selection from the
// annotation's target and dispatch.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAnnotationById } from "@/lib/db/repositories/annotationRepo";
import { getCanvasById } from "@/lib/db/repositories/canvasRepo";
import { createSelectionSnapshotRecord } from "@/lib/db/repositories/selectionRepo";
import { buildSelectionSnapshot } from "@/lib/dsl/snapshot";
import { listObjectsByCanvas, getObjectsByIds } from "@/lib/db/repositories/objectRepo";
import { listRegionsByCanvas, findRegionsContainingAny } from "@/lib/db/repositories/regionRepo";
import { listRelationsByCanvas } from "@/lib/db/repositories/relationRepo";
import { listAnnotationsByCanvas } from "@/lib/db/repositories/annotationRepo";
import { createAgentRunRecord, updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { getAgentProfile } from "@/lib/db/repositories/canvasRepo";
import { buildAgentContext } from "@/lib/context/builder";
import { buildUnderstanding } from "@/lib/agents/understanding";
import { executeAgentRun } from "@/lib/agents/runner";
import { genAgentRunId } from "@/lib/dsl/ids";
import { handler, parseBody, notFound, badRequest } from "@/lib/api/response";
import { runInBackground } from "@/lib/cloudflare/env";
import { assertCanvasOwner, requireUser } from "@/lib/auth/ownership";

const runSchema = z.object({
  agentId: z.string(),
  // Optionally provide a pre-built selection; otherwise we build one.
  selectionId: z.string().optional(),
  // If true, skip the understanding confirmation step and execute immediately.
  autoConfirm: z.boolean().default(false),
});

type Params = { params: Promise<{ annotationId: string }> };

export async function POST(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const user = await requireUser();
    const { annotationId } = await ctx.params;
    const body = await parseBody(req, runSchema);

    const annotation = await getAnnotationById(annotationId);
    if (!annotation) throw notFound("Annotation");
    await assertCanvasOwner(annotation.canvas_id, user.id);

    const agent = await getAgentProfile(body.agentId);
    if (!agent) throw notFound("Agent");

    // Build a selection from the annotation's target
    let selectionId = body.selectionId;
    if (!selectionId) {
      const objectIds = annotation.target.scope === "object"
        ? annotation.target.ids
        : annotation.target.scope === "image_region"
          ? annotation.target.ids
          : [];
      const regionIds = annotation.target.scope === "region"
        ? annotation.target.ids
        : [];

      const [objects, regions, relations, annotations] = await Promise.all([
        listObjectsByCanvas(annotation.canvas_id),
        listRegionsByCanvas(annotation.canvas_id),
        listRelationsByCanvas(annotation.canvas_id),
        listAnnotationsByCanvas(annotation.canvas_id),
      ]);

      // Build image_regions only when the annotation targets an image_region
      // with a bbox anchor.
      const imageRegions = [];
      if (
        annotation.target.scope === "image_region" &&
        annotation.target.anchor?.type === "bbox"
      ) {
        for (const oid of annotation.target.ids) {
          imageRegions.push({ object_id: oid, bbox: annotation.target.anchor.value });
        }
      }

      const snapshot = buildSelectionSnapshot({
        canvasId: annotation.canvas_id,
        objectIds,
        regionIds,
        annotationIds: [annotationId],
        imageRegions,
        objects,
        regions,
        relations,
        annotations,
      });
      const created = await createSelectionSnapshotRecord(snapshot);
      selectionId = created.id;
    }

    // Create the run
    const runId = genAgentRunId();
    let run = await createAgentRunRecord({
      id: runId,
      canvasId: annotation.canvas_id,
      agentId: agent.id,
      selectionId,
      annotationId,
    });

    // Build context + understanding
    const execCtx = await buildAgentContext({
      canvasId: annotation.canvas_id,
      selectionId,
      annotationId,
      agentId: agent.id,
      agent,
    });

    const understanding = await buildUnderstanding(
      execCtx,
      agent.name,
      agent.description,
      annotation,
    );

    run = await updateAgentRun(runId, {
      understanding,
      contextSummary: {
        object_count: execCtx.selection.objects.length,
        region_count: execCtx.selection.regions.length,
        annotation_count: execCtx.active_annotations.length,
        relation_count: execCtx.relations.length,
        persistent_constraints: execCtx.persistent_constraints.map((a) => a.intent.text),
        token_estimate: execCtx.token_estimate,
      },
    }) ?? run;

    // If autoConfirm, immediately execute
    if (body.autoConfirm) {
      runInBackground(
        executeAgentRun({
          runId,
          agent,
          ctx: execCtx,
          triggerAnnotation: annotation,
          canvasId: annotation.canvas_id,
          selectionId,
        }),
        (err) => {
          console.error(`[agent-run ${runId}] execution error`, err);
        },
      );
    }

    const final = await getAgentRunById_static(runId) ?? run;
    return NextResponse.json({ ok: true, data: final });
  });
}

// Lazy import to avoid circular dependency at module load
async function getAgentRunById_static(id: string) {
  const { getAgentRunById } = await import("@/lib/db/repositories/agentRunRepo");
  return getAgentRunById(id);
}
