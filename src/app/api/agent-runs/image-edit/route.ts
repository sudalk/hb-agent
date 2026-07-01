// POST /api/agent-runs/image-edit
//
// Step 1 of the annotated image edit flow: create the run and return its id
// IMMEDIATELY. The frontend sets it as activeRunId and starts polling, then
// calls POST /api/agent-runs/:id/execute-image-edit (step 2) which runs the
// slow vision + gpt-image-2 work synchronously.
//
// We split into two requests because the work takes ~45s — too long for
// ctx.waitUntil (30s cap on every Cloudflare plan). The execute endpoint runs
// synchronously in its own HTTP request (no duration limit while the client
// is connected), and the frontend's polling shows live progress meanwhile.
//
// Request: { canvasId, agentId, annotationId?, imageUrl, annotatedImage, annotations[] }
// Returns: { runId, status: "executing" }

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAgentRunRecord, updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { buildSelectionSnapshot } from "@/lib/dsl/snapshot";
import { createSelectionSnapshotRecord } from "@/lib/db/repositories/selectionRepo";
import { getCanvasById } from "@/lib/db/repositories/canvasRepo";
import { genAgentRunId } from "@/lib/dsl/ids";
import { nowIso } from "@/lib/utils/cn";
import { handler, badRequest, unauthorized } from "@/lib/api/response";
import { getSession } from "@/lib/auth/session";

const inputSchema = z.object({
  canvasId: z.string(),
  agentId: z.string(),
  annotationId: z.string().optional(),
  imageUrl: z.string(),
  annotatedImage: z.string(),
  annotations: z.array(z.object({
    text: z.string(),
    x: z.number().optional(),
    y: z.number().optional(),
  })).default([]),
});

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const body = await req.json().then((v) => inputSchema.parse(v));

    // Verify canvas ownership
    const canvas = await getCanvasById(body.canvasId);
    if (!canvas) throw badRequest("Canvas not found");
    if (canvas.owner_id !== user.id) throw badRequest("无权访问此画板");

    // Build a selection snapshot (empty — the image itself carries the context)
    const selection = await createSelectionSnapshotRecord(
      buildSelectionSnapshot({
        canvasId: body.canvasId,
        objectIds: [],
        regionIds: [],
        annotationIds: body.annotationId ? [body.annotationId] : [],
        objects: [],
        regions: [],
        relations: [],
        annotations: [],
      }),
    );

    // Create the run
    const runId = genAgentRunId();
    await createAgentRunRecord({
      id: runId,
      canvasId: body.canvasId,
      agentId: body.agentId,
      selectionId: selection.id,
      annotationId: body.annotationId,
    });

    // Set to executing + initial progress, then return immediately.
    // The frontend will call /execute-image-edit next.
    await updateAgentRun(runId, {
      status: "executing",
      progress: [
        { step: "读取图片", status: "done", started_at: nowIso(), note: "原图 + 批注图" },
        { step: "🔍 Vision 读图", status: "running", started_at: nowIso(), note: "分析批注中（约30秒）..." },
      ],
    });

    return NextResponse.json({ ok: true, data: { runId, status: "executing" } });
  });
}
