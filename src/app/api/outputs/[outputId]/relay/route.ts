// POST /api/outputs/:outputId/relay — hand an output off to another agent
//
// Creates a new Annotation on the output object and triggers a new AgentRun.
// This implements the "agent relay" flow: Product → Architecture → Review.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getOutputById } from "@/lib/db/repositories/outputRepo";
import { getCanvasById } from "@/lib/db/repositories/canvasRepo";
import { createAnnotationRecord } from "@/lib/db/repositories/annotationRepo";
import { createAnnotation } from "@/lib/dsl/factory";
import { detectIntentType } from "@/lib/annotations/detector";
import { handler, parseBody, notFound, badRequest } from "@/lib/api/response";

const relaySchema = z.object({
  agentId: z.string(),
  text: z.string().min(1).max(2000).optional(),
  // If the caller knows the target object (the inserted output object), pass it
  targetObjectId: z.string().optional(),
});

type Params = { params: Promise<{ outputId: string }> };

export async function POST(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { outputId } = await ctx.params;
    const body = await parseBody(req, relaySchema);

    const output = await getOutputById(outputId);
    if (!output) throw notFound("Output");

    const canvas = await getCanvasById(output.canvas_id);
    if (!canvas) throw notFound("Canvas");

    // Find the object that renders this output (if already inserted)
    const outputObject = canvas.objects.find(
      (o) => o.content.kind === "output" && o.content.output_id === output.id,
    );
    const targetObjectId = body.targetObjectId ?? outputObject?.id;
    if (!targetObjectId) {
      throw badRequest("Output has not been inserted into the canvas yet; cannot relay");
    }

    // Default relay text if not provided
    const text = body.text ?? `请基于此 Output 进一步分析`;

    // Auto-detect intent type
    const detected = detectIntentType(text);

    // Create an annotation on the output object
    const annotation = createAnnotation({
      canvasId: output.canvas_id,
      target: {
        scope: "object",
        ids: [targetObjectId],
      },
      intentType: detected.type,
      text,
      detectedBy: "auto",
      confidence: detected.confidence,
    });
    const created = await createAnnotationRecord(annotation);

    // The client is responsible for triggering the AgentRun via
    // POST /api/agent-runs with this annotation_id. We return the annotation
    // so the client can immediately dispatch.
    return NextResponse.json({
      ok: true,
      data: {
        annotation: created,
        suggested_agent_id: body.agentId,
        next_step: "POST /api/agent-runs with { canvasId, agentId, selectionId, annotationId }",
      },
    });
  });
}
