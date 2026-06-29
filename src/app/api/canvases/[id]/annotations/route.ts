// POST /api/canvases/:id/annotations — create an annotation
// GET  /api/canvases/:id/annotations — list annotations for a canvas

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCanvasById } from "@/lib/db/repositories/canvasRepo";
import { createAnnotationRecord, listAnnotationsByCanvas } from "@/lib/db/repositories/annotationRepo";
import { createAnnotation } from "@/lib/dsl/factory";
import {
  annotationAnchorSchema,
  annotationTargetSchema,
} from "@/lib/dsl/schemas";
import { ANNOTATION_INTENT_TYPES, ANNOTATION_TARGET_SCOPES } from "@/lib/dsl/constants";
import { detectIntentType } from "@/lib/annotations/detector";
import { handler, parseBody, notFound } from "@/lib/api/response";

const createSchema = z.object({
  target: annotationTargetSchema,
  intentType: z.enum(ANNOTATION_INTENT_TYPES).optional(),
  text: z.string().min(1).max(2000),
  persistent: z.boolean().optional(),
  // If the caller already classified the intent, pass it; otherwise we detect.
  anchor: annotationAnchorSchema.optional(),
  // Override target.scope if set explicitly
  scope: z.enum(ANNOTATION_TARGET_SCOPES).optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { id } = await ctx.params;
    const existing = await getCanvasById(id);
    if (!existing) throw notFound("Canvas");
    const annotations = await listAnnotationsByCanvas(id);
    return NextResponse.json({ ok: true, data: annotations });
  });
}

export async function POST(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { id: canvasId } = await ctx.params;
    const existing = await getCanvasById(canvasId);
    if (!existing) throw notFound("Canvas");
    const body = await parseBody(req, createSchema);

    // Auto-detect intent type if not provided.
    let intentType = body.intentType;
    let confidence: number | undefined;
    let detectedBy: "user" | "auto" = "user";
    if (!intentType) {
      const detected = detectIntentType(body.text);
      intentType = detected.type;
      confidence = detected.confidence;
      detectedBy = "auto";
    }

    const annotation = createAnnotation({
      canvasId,
      target: body.target,
      intentType,
      text: body.text,
      persistent: body.persistent,
      detectedBy,
      confidence,
    });

    const created = await createAnnotationRecord(annotation);
    return NextResponse.json({ ok: true, data: created });
  });
}
