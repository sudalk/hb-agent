// GET    /api/annotations/:annotationId
// PATCH  /api/annotations/:annotationId — update text / intent / status / persistent / target
// DELETE /api/annotations/:annotationId

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  deleteAnnotation,
  getAnnotationById,
  updateAnnotation,
} from "@/lib/db/repositories/annotationRepo";
import {
  annotationTargetSchema,
} from "@/lib/dsl/schemas";
import { ANNOTATION_INTENT_TYPES, ANNOTATION_STATUSES } from "@/lib/dsl/constants";
import { handler, parseBody, notFound } from "@/lib/api/response";

const patchSchema = z.object({
  text: z.string().min(1).max(2000).optional(),
  intentType: z.enum(ANNOTATION_INTENT_TYPES).optional(),
  status: z.enum(ANNOTATION_STATUSES).optional(),
  persistent: z.boolean().optional(),
  target: annotationTargetSchema.optional(),
  resolvedByAgentRunId: z.string().nullable().optional(),
});

type Params = { params: Promise<{ annotationId: string }> };

export async function GET(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { annotationId } = await ctx.params;
    const ann = await getAnnotationById(annotationId);
    if (!ann) throw notFound("Annotation");
    return NextResponse.json({ ok: true, data: ann });
  });
}

export async function PATCH(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { annotationId } = await ctx.params;
    const existing = await getAnnotationById(annotationId);
    if (!existing) throw notFound("Annotation");
    const body = await parseBody(req, patchSchema);
    const updated = await updateAnnotation(annotationId, {
      ...body,
      intent: body.text || body.intentType
        ? {
            type: body.intentType ?? existing.intent.type,
            text: body.text ?? existing.intent.text,
            detected_by: existing.intent.detected_by,
            confidence: existing.intent.confidence,
          }
        : undefined,
    });
    return NextResponse.json({ ok: true, data: updated });
  });
}

export async function DELETE(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { annotationId } = await ctx.params;
    const existing = await getAnnotationById(annotationId);
    if (!existing) throw notFound("Annotation");
    await deleteAnnotation(annotationId);
    return NextResponse.json({ ok: true, data: { id: annotationId } });
  });
}
