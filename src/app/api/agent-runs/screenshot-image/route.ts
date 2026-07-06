// POST /api/agent-runs/screenshot-image
//
// Deterministic canvas screenshot → image workflow.
// This intentionally bypasses Planner: the frontend sends a cropped canvas PNG
// plus the user's prompt, and we call gpt-image-2 edits directly.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { handler, parseBody, badRequest, notFound, unauthorized } from "@/lib/api/response";
import { getCanvasById, getAgentProfile } from "@/lib/db/repositories/canvasRepo";
import { createAnnotationRecord } from "@/lib/db/repositories/annotationRepo";
import { createSelectionSnapshotRecord } from "@/lib/db/repositories/selectionRepo";
import { createAgentRunRecord, getAgentRunById, updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { createOutputRecord } from "@/lib/db/repositories/outputRepo";
import { createAnnotation, createOutput } from "@/lib/dsl/factory";
import { buildSelectionSnapshot } from "@/lib/dsl/snapshot";
import { genAgentRunId } from "@/lib/dsl/ids";
import { llmEditImage } from "@/lib/llm/client";
import { storeFileFromBase64 } from "@/lib/storage/fileStorage";
import { nowIso } from "@/lib/utils/cn";

const screenshotSchema = z.object({
  canvasId: z.string(),
  agentId: z.string(),
  prompt: z.string().min(1).max(4000),
  screenshotDataUrl: z.string().min(100),
  bbox: z.object({
    x: z.number(),
    y: z.number(),
    width: z.number().positive(),
    height: z.number().positive(),
  }).optional(),
});

function parsePngDataUrl(dataUrl: string): { mime: string; base64: string; buffer: Buffer } {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw badRequest("Invalid screenshot data URL");
  }
  const [, mime, base64] = match;
  const buffer = Buffer.from(base64, "base64");
  if (buffer.byteLength === 0) {
    throw badRequest("Screenshot image is empty");
  }
  if (buffer.byteLength > 8 * 1024 * 1024) {
    throw badRequest("Screenshot image is too large");
  }
  return { mime, base64, buffer };
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");

    const body = await parseBody(req, screenshotSchema);
    const canvas = await getCanvasById(body.canvasId);
    if (!canvas) throw notFound("Canvas");
    if (canvas.owner_id !== user.id) throw unauthorized("无权访问此画板");

    const agent = await getAgentProfile(body.agentId);
    if (!agent) throw notFound("Agent");

    const screenshot = parsePngDataUrl(body.screenshotDataUrl);
    const reference = await storeFileFromBase64(screenshot.base64, screenshot.mime);
    const annotation = await createAnnotationRecord(createAnnotation({
      canvasId: body.canvasId,
      target: { scope: "canvas", ids: [] },
      intentType: "task",
      text: `截图生图：${body.prompt}`,
    }));

    const selection = await createSelectionSnapshotRecord(
      buildSelectionSnapshot({
        canvasId: body.canvasId,
        objectIds: [],
        regionIds: [],
        annotationIds: [annotation.id],
        imageRegions: [],
        objects: [],
        regions: [],
        relations: [],
        annotations: [annotation],
      }),
    );

    const runId = genAgentRunId();
    await createAgentRunRecord({
      id: runId,
      canvasId: body.canvasId,
      agentId: agent.id,
      selectionId: selection.id,
      annotationId: annotation.id,
    });

    const prompt = [
      "Use the provided canvas screenshot as a visual reference.",
      "Preserve the rough composition, layout, spatial relationships, and key visual cues.",
      "Render it as a polished final image. Do not include UI chrome or selection handles.",
      "",
      "User instruction:",
      body.prompt,
    ].join("\n");

    try {
      await updateAgentRun(runId, {
        status: "executing",
        startedAt: nowIso(),
        progress: [
          { step: "读取截图", status: "done", started_at: nowIso(), note: `${Math.round(body.bbox?.width ?? 0)}x${Math.round(body.bbox?.height ?? 0)}` },
          { step: "🎨 gpt-image-2 根据截图生成", status: "running", started_at: nowIso(), note: "生成中..." },
        ],
      });

      const images = await llmEditImage({
        imageBuffer: screenshot.buffer,
        prompt,
        size: "1024x1024",
        n: 1,
      });
      if (images.length === 0) {
        throw new Error("Image edit returned no results");
      }

      const output = createOutput({
        canvasId: body.canvasId,
        agentRunId: runId,
        source: {
          selection_id: selection.id,
          annotation_id: annotation.id,
          agent_id: agent.id,
          context_ref_ids: [],
        },
        type: "canvas_patch",
        title: "🖼️ 截图参考生图",
        content: {
          summary: `根据画布截图生成：${body.prompt.slice(0, 80)}`,
          body: {
            image_prompt: prompt,
            user_prompt: body.prompt,
            generated_image_url: images[0].url,
            reference_image_url: reference.url,
            reference_bbox: body.bbox,
          },
          markdown: "",
          suggested_relations: [],
          suggested_annotations: [],
        },
      });
      await createOutputRecord(output);

      await updateAgentRun(runId, {
        status: "awaiting_confirmation",
        finishedAt: nowIso(),
        progress: [
          { step: "读取截图", status: "done", started_at: nowIso(), note: "画布区域截图" },
          { step: "🎨 gpt-image-2 根据截图生成", status: "done", started_at: nowIso(), note: "新图已生成" },
          { step: "生成完成", status: "done", started_at: nowIso(), note: "等待确认插入画布" },
        ],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await updateAgentRun(runId, {
        status: "failed",
        error: message,
        finishedAt: nowIso(),
        progress: [
          { step: "读取截图", status: "done", started_at: nowIso(), note: "画布区域截图" },
          { step: "🎨 gpt-image-2 根据截图生成", status: "failed", started_at: nowIso(), note: message.slice(0, 120) },
        ],
      }).catch(() => {});
    }

    const final = await getAgentRunById(runId);
    return NextResponse.json({ ok: true, data: final });
  });
}
