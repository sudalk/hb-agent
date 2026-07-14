// POST /api/agent-runs/:runId/execute-image-edit
//
// Step 2 of the annotated image edit flow: run vision + gpt-image-2 edit +
// create Output SYNCHRONOUSLY (the HTTP request stays open until done).
//
// The frontend calls this right after POST /api/agent-runs/image-edit returns
// the runId. By then the frontend has already set activeRunId and started
// polling, so the user sees live progress (Vision 读图 → gpt-image-2 编辑)
// while this request is in flight.
//
// Runs synchronously (not ctx.waitUntil) — vision (~10s) + image edit (~35s)
// exceeds Cloudflare's 30s waitUntil cap. The HTTP request has no duration
// limit while the client is connected.
//
// Request: { imageUrl, annotatedImage, annotations[] }
// Returns: the final run state.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { llmGenerateText, llmEditImage, localImageToDataUrl } from "@/lib/llm/client";
import { getAgentRunById, updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { createOutput } from "@/lib/dsl/factory";
import { createOutputRecord } from "@/lib/db/repositories/outputRepo";
import { nowIso } from "@/lib/utils/cn";
import { handler, notFound, badRequest } from "@/lib/api/response";
import { getVisionModelSetting } from "@/lib/db/repositories/appSettingRepo";
import { assertCanvasOwner, requireUser } from "@/lib/auth/ownership";

const inputSchema = z.object({
  imageUrl: z.string(),
  annotatedImage: z.string(),
  annotations: z.array(z.object({
    text: z.string(),
    x: z.number().optional(),
    y: z.number().optional(),
  })).default([]),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ runId: string }> }) {
  return handler(async () => {
    const user = await requireUser();
    const { runId } = await ctx.params;
    const body = await req.json().then((v) => inputSchema.parse(v));

    const run = await getAgentRunById(runId);
    if (!run) throw notFound("AgentRun");
    await assertCanvasOwner(run.canvas_id, user.id);
    if (run.status !== "executing") {
      throw badRequest(`Run status is ${run.status}, expected executing`);
    }

    try {
      await runImageEdit(
        runId,
        run.canvas_id,
        run.selection_id,
        run.agent_id,
        run.annotation_id ?? undefined,
        body,
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error("[execute-image-edit] failed:", errMsg);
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

async function runImageEdit(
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

  // Step 2: Send both images to vision → get structured edit prompt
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
    model: await getVisionModelSetting(),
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
