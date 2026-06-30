// POST /api/agent-runs/image-edit
//
// Annotated image edit flow (self-contained):
//   Request: { canvasId, agentId, annotationId?, imageUrl, annotatedImage, annotations[] }
//   1. Creates a run (does NOT trigger the 3-role executeAgentRun)
//   2. Runs vision → gpt-image-2 edit → create Output → update run SYNCHRONOUSLY
//      (the HTTP request stays open until done)
//   3. Returns the final run state
//
// This is separate from POST /api/agent-runs (which triggers the 3-role flow).
//
// Runs SYNCHRONOUSLY (not ctx.waitUntil) — vision (~10s) + image edit (~35s)
// exceeds Cloudflare's 30s waitUntil cap. The HTTP request has no duration
// limit while the client is connected; frontend polling shows live progress.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { llmGenerateText, llmEditImage, localImageToDataUrl } from "@/lib/llm/client";
import { createAgentRunRecord, getAgentRunById, updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { createOutput } from "@/lib/dsl/factory";
import { buildSelectionSnapshot } from "@/lib/dsl/snapshot";
import { createOutputRecord } from "@/lib/db/repositories/outputRepo";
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

    // Create the run (status: executing, will NOT trigger executeAgentRun)
    const runId = genAgentRunId();
    const run = await createAgentRunRecord({
      id: runId,
      canvasId: body.canvasId,
      agentId: body.agentId,
      selectionId: selection.id,
      annotationId: body.annotationId,
    });

    // Update to executing + initial progress
    await updateAgentRun(runId, {
      status: "executing",
      progress: [
        { step: "读取图片", status: "done", started_at: nowIso(), note: "原图 + 批注图" },
        { step: "🔍 Vision 读图", status: "running", started_at: nowIso(), note: "分析批注中（约30秒）..." },
      ],
    });

    // Run synchronously — the runner writes progress to DB at each step.
    try {
      await runImageEditInBackground(runId, body.canvasId, selection.id, body.agentId, body.annotationId, body);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error("[image-edit] failed:", errMsg);
      await updateAgentRun(runId, {
        status: "failed",
        error: errMsg,
        finishedAt: nowIso(),
        progress: [
          { step: "读取图片", status: "done", started_at: nowIso() },
          { step: "🔍 Vision 读图", status: "failed", started_at: nowIso(), note: errMsg.slice(0, 100) },
        ],
      }).catch(() => {});
    }

    const final = await getAgentRunById(runId);
    return NextResponse.json({ ok: true, data: final });
  });
}

async function runImageEditInBackground(
  runId: string,
  canvasId: string,
  selectionId: string,
  agentId: string,
  annotationId: string | undefined,
  body: { imageUrl: string; annotatedImage: string; annotations: Array<{ text: string; x?: number; y?: number }> },
) {
  // Step 1: Read original image as base64
  const originalDataUrl = await localImageToDataUrl(body.imageUrl);
  if (!originalDataUrl) {
    throw new Error("Cannot read original image");
  }

  // Step 2: Send both images to gpt-5.5 vision → get structured edit prompt
  const visionSystem = `你是一个图片编辑助手。用户在图片上画了批注（文字+箭头），箭头指向需要修改的部位。
你要：
1. 看原图和批注图
2. 理解每条批注的文字 + 箭头指向的位置
3. 输出一条英文 edit prompt，描述如何修改图片

输出格式：纯英文 prompt，不要任何解释。例如：
"Change the text in the top-left corner to 'Hello World'. Make the background warmer with golden tones."`;

  const visionMessages = [
    {
      role: "user" as const,
      content: [
        { type: "text" as const, text: `批注信息：\n${body.annotations.map((a, i) => `${i + 1}. "${a.text}" (位置: ${a.x ? (a.x * 100).toFixed(0) : "?"}%, ${a.y ? (a.y * 100).toFixed(0) : "?"}%)`).join("\n")}` },
        { type: "image" as const, image: originalDataUrl },
        { type: "image" as const, image: body.annotatedImage },
      ],
    },
  ];

  const editPrompt = await llmGenerateText({
    model: "gpt-5.5",
    system: visionSystem,
    messages: visionMessages,
    temperature: 0.3,
  });

  // Update progress
  await updateAgentRun(runId, {
    progress: [
      { step: "读取图片", status: "done", started_at: nowIso(), note: "原图 + 批注图" },
      { step: "🔍 Vision 读图", status: "done", started_at: nowIso(), note: editPrompt.slice(0, 60) },
      { step: "🎨 gpt-image-2 编辑", status: "running", started_at: nowIso(), note: "生成中（约60秒）..." },
    ],
  });

  // Step 3: Call gpt-image-2 with original image + vision's prompt
  const base64 = originalDataUrl.replace(/^data:[^;]+;base64,/, "");
  const imgs = await llmEditImage({
    imageBuffer: Buffer.from(base64, "base64"),
    prompt: editPrompt,
    size: "1024x1024",
    n: 1,
  });

  if (imgs.length === 0) {
    throw new Error("Image edit returned no results");
  }

  // Step 4: Create an Output with the new image
  const output = createOutput({
    canvasId,
    agentRunId: runId,
    source: {
      selection_id: selectionId,
      annotation_id: annotationId,
      agent_id: agentId,
      context_ref_ids: [],
    },
    type: "canvas_patch",
    title: `🖼️ 精修图片`,
    content: {
      summary: `按 ${body.annotations.length} 条批注精修`,
      body: {
        image_prompt: editPrompt,
        generated_image_url: imgs[0].url,
      },
      markdown: "",
      suggested_relations: [],
      suggested_annotations: [],
    },
  });
  await createOutputRecord(output);

  // Update run to awaiting_confirmation
  await updateAgentRun(runId, {
    status: "awaiting_confirmation",
    progress: [
      { step: "读取图片", status: "done", started_at: nowIso(), note: "原图 + 批注图" },
      { step: "🔍 Vision 读图", status: "done", started_at: nowIso(), note: editPrompt.slice(0, 60) },
      { step: "🎨 gpt-image-2 编辑", status: "done", started_at: nowIso(), note: "新图已生成" },
      { step: "生成完成", status: "done", started_at: nowIso(), note: "等待确认插入画布" },
    ],
  });
}
