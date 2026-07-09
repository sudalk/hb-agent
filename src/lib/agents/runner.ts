// Agent Runner — one-step execution with real progress logs.
//
// Flow:
//   1. buildAgentContext()
//   2. Decide output schema based on request (diagram vs canvas_patch)
//   3. Log real progress at each step
//   4. Call LLM → get structured output
//   5. For diagram: render mermaid → SVG → save → insert as image object
//   6. For canvas_patch with image_prompt: call gpt-image-2 → insert image
//   7. For image edit (selection has image): call gpt-5.5 vision → gpt-image-2 /images/edits
//   8. createOutput() → status = 'succeeded'

import { llmGenerateImage, llmEditImage, llmGenerateObject } from "@/lib/llm/client";
import { contextToMessages, type BuiltContext } from "@/lib/context/builder";
import { createOutput } from "@/lib/dsl/factory";
import { createOutputRecord } from "@/lib/db/repositories/outputRepo";
import { updateAgentRun } from "@/lib/db/repositories/agentRunRepo";
import { updateAnnotation } from "@/lib/db/repositories/annotationRepo";
import { genOutputId, genRunStepId } from "@/lib/dsl/ids";
import { nowIso } from "@/lib/utils/cn";
import { storeFileFromBase64 } from "@/lib/storage/fileStorage";
import { z } from "zod";
import type {
  AgentProfile,
  Output,
  OutputContent,
  RunProgressEntry,
  RunStep,
  ExecutionPlan,
  ReviewVerdict,
} from "@/lib/dsl/types";
import { getOutputSchema } from "@/lib/agents/schemas";
import type { Annotation } from "@/lib/dsl/types";
import { getBuiltInAgentByRole } from "@/lib/agents/profiles";
import { withConfiguredModel } from "@/lib/db/repositories/appSettingRepo";

// ────────────────────────────────────────────────────────────────
// Execute
// ────────────────────────────────────────────────────────────────

export type GenerateMode = "text" | "diagram" | "image";

export interface ExecuteParams {
  runId: string;
  agent: AgentProfile;
  ctx: BuiltContext;
  triggerAnnotation?: Annotation;
  canvasId: string;
  selectionId: string;
  mode?: GenerateMode;
}

// Helper: write a progress log entry and persist to DB
async function log(runId: string, progress: RunProgressEntry[], step: string, status: "running" | "done" | "failed", note?: string) {
  const entry: RunProgressEntry = {
    step,
    status,
    started_at: nowIso(),
    note,
  };
  // Replace any existing entry with the same step name, else append
  const idx = progress.findIndex((p) => p.step === step);
  if (idx >= 0) {
    progress[idx] = entry;
  } else {
    progress.push(entry);
  }
  await updateAgentRun(runId, { progress: [...progress] });
}

// Helper: write a run step entry and persist to DB
async function logStep(runId: string, steps: RunStep[], step: RunStep) {
  const idx = steps.findIndex((s) => s.id === step.id);
  if (idx >= 0) {
    steps[idx] = step;
  } else {
    steps.push(step);
  }
  await updateAgentRun(runId, { steps: [...steps] });
}

// Pick output schema based on the explicit mode (from UI buttons).
function pickOutputSchema(mode: GenerateMode | undefined, ctx: BuiltContext): { id: string; reason: string } {
  const hasImage = ctx.selection.objects.some((o) => o.content.kind === "image");

  if (mode === "image") {
    if (hasImage) {
      return { id: "canvas_patch", reason: "图片模式（编辑选中图片）→ 图生图" };
    }
    return { id: "canvas_patch", reason: "图片模式 → gpt-image-2 文生图" };
  }

  if (mode === "diagram") {
    return { id: "diagram", reason: "流程图模式 → Mermaid" };
  }

  return { id: "canvas_patch", reason: "文本模式 → 生成文字内容" };
}

function modePromptHint(mode: GenerateMode | undefined): string {
  if (mode === "diagram") {
    return "\n\n## 当前模式：流程图\n用户选择了流程图模式。你必须输出 diagram 类型，生成高质量的 Mermaid 代码。不要生成图片或纯文本。";
  }
  if (mode === "image") {
    return "\n\n## 当前模式：图片\n用户选择了图片模式。你必须输出 canvas_patch 类型，并填写 image_prompt 字段（英文描述）。如果选中了图片，image_prompt 描述如何编辑；否则描述要生成什么图片。不要生成 Mermaid 或纯文本。";
  }
  return "\n\n## 当前模式：文本\n用户选择了文本模式。你必须输出 canvas_patch 类型。正文、方案、总结、PRD 这类长文本必须放在一个主 text 形状里，使用 Markdown 段落组织，不要一行拆一个形状。不要生成 Mermaid 或图片。";
}

// Zod schemas for Planner and Reviewer (inline, not registered in the schema registry)
const plannerSchema = z.object({
  goal: z.string(),
  mode: z.enum(["text", "diagram", "image"]),
  steps: z.array(z.object({
    action: z.string(),
    target: z.string(),
    detail: z.string().optional(),
  })),
  notes: z.string().optional(),
});

const reviewerSchema = z.object({
  summary: z.string(),
  passed: z.boolean(),
  score: z.number(),
  issues: z.array(z.object({
    severity: z.enum(["warning", "error"]),
    message: z.string(),
  })).optional(),
  suggestions: z.array(z.string()).optional(),
});

export async function executeAgentRun(params: ExecuteParams): Promise<Output> {
  const { runId, agent, ctx, triggerAnnotation, canvasId, selectionId, mode } = params;
  const progress: RunProgressEntry[] = [];
  const steps: RunStep[] = [];

  await updateAgentRun(runId, {
    status: "planning",
    startedAt: nowIso(),
    progress: [],
    steps: [],
  });

  try {
    // Step 1: 读取上下文
    await log(runId, progress, "读取上下文", "running");
    const objCount = ctx.selection.objects.length;
    const annCount = ctx.active_annotations.length;
    const hasImage = ctx.selection.objects.some((o) => o.content.kind === "image");
    await log(runId, progress, "读取上下文", "done",
      `${objCount} 个对象${hasImage ? "（含图片）" : ""}，${annCount} 条批注`);

    // Step 2: Planner — 生成执行计划
    await log(runId, progress, "🧭 Planner 分析需求", "running");
    const planner = await withConfiguredModel(getBuiltInAgentByRole("planner") ?? agent);
    const planStep: RunStep = {
      id: genRunStepId(),
      role: "planner",
      status: "running",
      started_at: nowIso(),
    };
    await logStep(runId, steps, planStep);

    const { system: planSystem, messages: planMessages } = await contextToMessages(ctx);
    // Tell Planner what mode the user selected — it MUST use this mode
    const modeHint = mode
      ? `\n\n## 当前模式：${mode === "diagram" ? "流程图" : mode === "image" ? "图片" : "文本"}\n用户已经选好了模式，你的 mode 字段必须是 "${mode}"，不能改成别的。`
      : "";
    const planResult = await llmGenerateObject({
      model: planner.model,
      system: planner.system_prompt + modeHint + (planSystem ? "\n\n" + planSystem : ""),
      messages: planMessages as never,
      schema: plannerSchema,
      temperature: planner.temperature ?? 0.3,
    });
    const plan = planResult.object as ExecutionPlan;
    // Force the mode to match what user selected (in case Planner ignores the hint)
    const effectiveMode = mode ?? plan.mode;
    plan.mode = effectiveMode;
    planStep.output = plan as never;
    planStep.status = "done";
    planStep.finished_at = nowIso();
    planStep.note = `目标: ${plan.goal}`;
    await logStep(runId, steps, planStep);
    await updateAgentRun(runId, { plan });
    await log(runId, progress, "🧭 Planner 分析需求", "done",
      `目标: ${plan.goal} | ${plan.steps.length} 步`);

    // Step 3: 等待用户确认计划
    await log(runId, progress, "⏳ 等待计划确认", "done", "用户可确认或修改计划");
    await updateAgentRun(runId, {
      status: "awaiting_plan_confirmation",
      progress: [...progress],
      plan,
    });

    // Mark trigger annotation as done (plan phase complete)
    if (triggerAnnotation) {
      await updateAnnotation(triggerAnnotation.id, {
        status: "done",
        resolvedByAgentRunId: runId,
      });
    }

    // NOTE: Execution pauses here. The frontend will call /api/agent-runs/:id/execute-plan
    // to resume with Generator + Reviewer after the user confirms the plan.

    // No output created yet — Generator will create the real output in the next phase.
    return null as never;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await log(runId, progress, "执行失败", "failed", errMsg);
    await updateAgentRun(runId, {
      status: "failed",
      error: errMsg,
      finishedAt: nowIso(),
      progress: [...progress],
    });
    throw err;
  }
}

// ────────────────────────────────────────────────────────────────
// Re-plan with user feedback — re-runs Planner with the previous plan + feedback
// ────────────────────────────────────────────────────────────────

export async function executeReplan(params: {
  runId: string;
  canvasId: string;
  selectionId: string;
  agent: AgentProfile;
  ctx: BuiltContext;
  triggerAnnotation?: Annotation;
  prevPlan?: ExecutionPlan;
  feedback: string;
}): Promise<void> {
  const { runId, agent, ctx, triggerAnnotation, prevPlan, feedback } = params;
  const progress: RunProgressEntry[] = [];
  const steps: RunStep[] = [];

  await updateAgentRun(runId, { status: "planning", progress: [], steps: [] });

  try {
    // Read context
    await log(runId, progress, "读取上下文", "running");
    await log(runId, progress, "读取上下文", "done", "带反馈重新规划");

    // Planner with feedback
    await log(runId, progress, "🧭 Planner 重新规划", "running");
    const planner = await withConfiguredModel(getBuiltInAgentByRole("planner") ?? agent);
    const planStep: RunStep = {
      id: genRunStepId(),
      role: "planner",
      status: "running",
      started_at: nowIso(),
    };
    await logStep(runId, steps, planStep);

    const { system: planSystem, messages: planMessages } = await contextToMessages(ctx);
    const feedbackHint = feedback
      ? `\n\n## 用户反馈\n用户对上一个计划不满意，反馈如下：\n${feedback}\n\n请根据反馈调整计划。上一个计划的目标是：${prevPlan?.goal ?? "（无）"}`
      : "";
    const planResult = await llmGenerateObject({
      model: planner.model,
      system: planner.system_prompt + feedbackHint + (planSystem ? "\n\n" + planSystem : ""),
      messages: planMessages as never,
      schema: plannerSchema,
      temperature: planner.temperature ?? 0.3,
    });
    const plan = planResult.object as ExecutionPlan;
    planStep.output = plan as never;
    planStep.status = "done";
    planStep.finished_at = nowIso();
    planStep.note = `目标: ${plan.goal}`;
    await logStep(runId, steps, planStep);
    await updateAgentRun(runId, { plan });
    await log(runId, progress, "🧭 Planner 重新规划", "done", `目标: ${plan.goal}`);

    // Wait for user confirmation
    await log(runId, progress, "⏳ 等待计划确认", "done", "用户可确认或修改计划");
    await updateAgentRun(runId, {
      status: "awaiting_plan_confirmation",
      progress: [...progress],
      plan,
    });

    if (triggerAnnotation) {
      await updateAnnotation(triggerAnnotation.id, {
        status: "done",
        resolvedByAgentRunId: runId,
      });
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await log(runId, progress, "执行失败", "failed", errMsg);
    await updateAgentRun(runId, {
      status: "failed",
      error: errMsg,
      finishedAt: nowIso(),
      progress: [...progress],
    });
    throw err;
  }
}

// ────────────────────────────────────────────────────────────────
// Regenerate product with user feedback — re-runs Generator + Reviewer
// ────────────────────────────────────────────────────────────────

export async function executeRegenerate(params: {
  runId: string;
  canvasId: string;
  selectionId: string;
  agent: AgentProfile;
  ctx: BuiltContext;
  triggerAnnotation?: Annotation;
  prevPlan?: ExecutionPlan;
  feedback: string;
}): Promise<void> {
  const { runId, canvasId, selectionId, agent, ctx, triggerAnnotation, prevPlan, feedback } = params;
  const progress: RunProgressEntry[] = [];
  const { getAgentRunById } = await import("@/lib/db/repositories/agentRunRepo");
  const existing = await getAgentRunById(runId);
  if (!existing) throw new Error("Run not found");
  const steps: RunStep[] = [...(existing.steps ?? [])];
  const plan = existing.plan ?? prevPlan;
  if (!plan) throw new Error("No plan found for run");

  await updateAgentRun(runId, { status: "executing", progress: [] });

  try {
    const mode = plan.mode;
    const decision = pickOutputSchema(mode, ctx);
    const schema = getOutputSchema(decision.id);
    (ctx as { output_schema: typeof schema }).output_schema = schema;

    // Generator with feedback
    await log(runId, progress, "⚡ Generator 重新生成", "running");
    const generator = await withConfiguredModel(getBuiltInAgentByRole("generator") ?? agent);
    const genStep: RunStep = {
      id: genRunStepId(),
      role: "generator",
      status: "running",
      started_at: nowIso(),
      input: { plan, feedback } as never,
      iteration: (existing.steps?.filter((s) => s.role === "generator").length ?? 0) + 1,
    };
    await logStep(runId, steps, genStep);

    const { system, messages } = await contextToMessages(ctx);
    const feedbackHint = feedback
      ? `\n\n## 用户反馈\n用户对上一个产物不满意，反馈如下：\n${feedback}\n请根据反馈调整生成内容。`
      : "";
    const llmResult = await llmGenerateObject({
      model: generator.model,
      system: generator.system_prompt + modePromptHint(mode) + feedbackHint + (system ? "\n\n" + system : ""),
      messages: messages as never,
      schema: schema.zod as never,
      temperature: generator.temperature ?? 0.7,
    });
    const body = llmResult.object as Record<string, unknown> & { summary?: string };
    genStep.output = body as never;
    genStep.status = "done";
    genStep.finished_at = nowIso();
    genStep.note = body.summary ? String(body.summary).slice(0, 60) : "已生成";
    await logStep(runId, steps, genStep);
    await log(runId, progress, "⚡ Generator 重新生成", "done",
      body.summary ? `返回: ${body.summary}`.slice(0, 80) : "已返回");

    // Post-processing (same as executeGeneratorAndReviewer)
    await log(runId, progress, "后处理", "running");
    let outputType = schema.type;
    let outputTitle = body.summary ?? "AI 生成结果";

    if (decision.id === "diagram") {
      await log(runId, progress, "Mermaid 代码已生成", "done", `${(body.mermaid_code as string)?.length ?? 0} 字符`);
      outputTitle = `📊 ${body.summary ?? "Mermaid 图表"}`;
    } else if (decision.id === "canvas_patch") {
      const patchBody = body as { image_prompt?: string; shapes?: unknown[]; generated_image_url?: string };
      const selectedImage = ctx.selection.objects.find((o) => o.content.kind === "image");
      // Track whether the plan required an image — if so and image gen fails,
      // we must mark the run as failed (not succeeded) so the user can retry.
      let imageRequired = false;
      let imageGenFailed = false;
      if (selectedImage && patchBody.image_prompt) {
        imageRequired = true;
        await log(runId, progress, "调用 gpt-image-2 图生图", "running");
        try {
          const { localImageToDataUrl } = await import("@/lib/llm/client");
          const imgUrl = selectedImage.content.kind === "image" ? selectedImage.content.url : "";
          const dataUrl = await localImageToDataUrl(imgUrl);
          if (!dataUrl) {
            imageGenFailed = true;
            await log(runId, progress, "调用 gpt-image-2 图生图", "failed", "图片读取失败");
          } else {
            const base64 = dataUrl.replace(/^data:[^;]+;base64,/, "");
            const imgs = await llmEditImage({
              imageBuffer: Buffer.from(base64, "base64"),
              prompt: patchBody.image_prompt,
              size: "1024x1024",
              n: 1,
            });
            if (imgs.length > 0) {
              body.generated_image_url = imgs[0].url;
              await log(runId, progress, "调用 gpt-image-2 图生图", "done", "新图已生成");
              outputTitle = "🖼️ AI 编辑图片";
            } else {
              imageGenFailed = true;
            }
          }
        } catch (e) {
          imageGenFailed = true;
          await log(runId, progress, "调用 gpt-image-2 图生图", "failed", (e as Error).message);
        }
      } else if (patchBody.image_prompt && patchBody.image_prompt.trim()) {
        imageRequired = true;
        await log(runId, progress, "调用 gpt-image-2 文生图", "running");
        try {
          const imgs = await llmGenerateImage({
            prompt: patchBody.image_prompt,
            size: "1024x1024",
            n: 1,
          });
          if (imgs.length > 0) {
            body.generated_image_url = imgs[0].url;
            await log(runId, progress, "调用 gpt-image-2 文生图", "done", "图片已生成");
            outputTitle = "🖼️ AI 生成图片";
          } else {
            imageGenFailed = true;
          }
        } catch (e) {
          imageGenFailed = true;
          await log(runId, progress, "调用 gpt-image-2 文生图", "failed", (e as Error).message);
        }
      }

      // If the plan required an image but generation failed, abort the run
      // (don't create a half-output and mark the run as succeeded — that
      // confused users into thinking an image was produced when it wasn't).
      if (imageRequired && imageGenFailed) {
        await updateAgentRun(runId, {
          status: "failed",
          error: "图片生成失败，可点击重新生成重试",
          finishedAt: nowIso(),
          progress,
        }).catch(() => {});
        return;
      }
    }
    await log(runId, progress, "后处理", "done");

    // Reviewer
    await log(runId, progress, "🔍 Reviewer 审查", "running");
    const reviewer = await withConfiguredModel(getBuiltInAgentByRole("reviewer") ?? agent);
    const revStep: RunStep = {
      id: genRunStepId(),
      role: "reviewer",
      status: "running",
      started_at: nowIso(),
      input: { artifact: body } as never,
    };
    await logStep(runId, steps, revStep);
    try {
      const revResult = await llmGenerateObject({
        model: reviewer.model,
        system: reviewer.system_prompt,
        messages: [
          { role: "user", content: `计划: ${JSON.stringify(plan)}\n\n产物: ${JSON.stringify(body).slice(0, 2000)}` },
        ] as never,
        schema: reviewerSchema,
        temperature: reviewer.temperature ?? 0.3,
      });
      const verdict = revResult.object as ReviewVerdict;
      revStep.output = verdict as never;
      revStep.status = "done";
      revStep.finished_at = nowIso();
      revStep.note = `${verdict.passed ? "通过" : "不通过"} (${verdict.score}/10)`;
      await logStep(runId, steps, revStep);
      await log(runId, progress, "🔍 Reviewer 审查", "done",
        `${verdict.passed ? "✅ 通过" : "❌ 不通过"} (${verdict.score}/10)`);
    } catch (e) {
      revStep.status = "failed";
      revStep.note = (e as Error).message;
      await logStep(runId, steps, revStep);
      await log(runId, progress, "🔍 Reviewer 审查", "failed", (e as Error).message);
    }

    // Create output + await confirmation
    await log(runId, progress, "保存结果", "running");
    const content: OutputContent = {
      summary: body.summary ?? "",
      body: body as Record<string, unknown>,
      markdown: "",
      suggested_relations: [],
      suggested_annotations: [],
    };
    const output = createOutput({
      canvasId,
      agentRunId: runId,
      source: {
        selection_id: selectionId,
        annotation_id: triggerAnnotation?.id,
        agent_id: agent.id,
        context_ref_ids: ctx.selection.objects.map((o) => o.id),
      },
      type: outputType,
      title: outputTitle,
      content,
    });
    await createOutputRecord(output);

    await log(runId, progress, "⏳ 等待产物确认", "done", "用户可插入画布或重新生成");
    await updateAgentRun(runId, {
      status: "awaiting_confirmation",
      progress: [...progress],
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await log(runId, progress, "执行失败", "failed", errMsg);
    await updateAgentRun(runId, {
      status: "failed",
      error: errMsg,
      finishedAt: nowIso(),
      progress: [...progress],
    });
    throw err;
  }
}

// ────────────────────────────────────────────────────────────────
// Resume execution after plan confirmation — runs Generator + Reviewer
// ────────────────────────────────────────────────────────────────

export async function executeGeneratorAndReviewer(params: {
  runId: string;
  canvasId: string;
  selectionId: string;
  agent: AgentProfile;
  ctx: BuiltContext;
  triggerAnnotation?: Annotation;
}): Promise<void> {
  const { runId, canvasId, selectionId, agent, ctx, triggerAnnotation } = params;
  const progress: RunProgressEntry[] = [];
  // Load existing progress + steps + plan from DB
  const { getAgentRunById } = await import("@/lib/db/repositories/agentRunRepo");
  const existing = await getAgentRunById(runId);
  if (!existing) throw new Error("Run not found");
  progress.push(...(existing.progress ?? []));
  const steps: RunStep[] = [...(existing.steps ?? [])];
  const plan = existing.plan;
  if (!plan) throw new Error("No plan found for run");

  await updateAgentRun(runId, { status: "executing", progress: [...progress] });

  try {
    const mode = plan.mode;
    const decision = pickOutputSchema(mode, ctx);
    const schema = getOutputSchema(decision.id);
    (ctx as { output_schema: typeof schema }).output_schema = schema;

    // Step 4: Generator — 按计划生成
    await log(runId, progress, "⚡ Generator 生成内容", "running");
    const generator = await withConfiguredModel(getBuiltInAgentByRole("generator") ?? agent);
    const genStep: RunStep = {
      id: genRunStepId(),
      role: "generator",
      status: "running",
      started_at: nowIso(),
      input: { plan } as never,
    };
    await logStep(runId, steps, genStep);

    const { system, messages } = await contextToMessages(ctx);
    const llmResult = await llmGenerateObject({
      model: generator.model,
      system: generator.system_prompt + modePromptHint(mode) + (system ? "\n\n" + system : ""),
      messages: messages as never,
      schema: schema.zod as never,
      temperature: generator.temperature ?? 0.7,
    });
    const body = llmResult.object as Record<string, unknown> & { summary?: string };
    genStep.output = body as never;
    genStep.status = "done";
    genStep.finished_at = nowIso();
    genStep.note = body.summary ? String(body.summary).slice(0, 60) : "已生成";
    await logStep(runId, steps, genStep);
    await log(runId, progress, "⚡ Generator 生成内容", "done",
      body.summary ? `返回: ${body.summary}`.slice(0, 80) : "已返回");

    // Step 5: 后处理（生图 / 图生图）
    await log(runId, progress, "后处理", "running");
    let outputType = schema.type;
    let outputTitle = body.summary ?? "AI 生成结果";

    if (decision.id === "diagram") {
      await log(runId, progress, "Mermaid 代码已生成", "done", `${(body.mermaid_code as string)?.length ?? 0} 字符`);
      outputTitle = `📊 ${body.summary ?? "Mermaid 图表"}`;
    } else if (decision.id === "canvas_patch") {
      const patchBody = body as { image_prompt?: string; shapes?: unknown[]; generated_image_url?: string };
      const selectedImage = ctx.selection.objects.find((o) => o.content.kind === "image");
      // Track whether the plan required an image — if so and image gen fails,
      // we must mark the run as failed (not succeeded) so the user can retry.
      let imageRequired = false;
      let imageGenFailed = false;
      if (selectedImage && patchBody.image_prompt) {
        imageRequired = true;
        await log(runId, progress, "调用 gpt-image-2 图生图", "running");
        try {
          const { localImageToDataUrl } = await import("@/lib/llm/client");
          const imgUrl = selectedImage.content.kind === "image" ? selectedImage.content.url : "";
          const dataUrl = await localImageToDataUrl(imgUrl);
          if (!dataUrl) {
            imageGenFailed = true;
            await log(runId, progress, "调用 gpt-image-2 图生图", "failed", "图片读取失败");
          } else {
            const base64 = dataUrl.replace(/^data:[^;]+;base64,/, "");
            const imgs = await llmEditImage({
              imageBuffer: Buffer.from(base64, "base64"),
              prompt: patchBody.image_prompt,
              size: "1024x1024",
              n: 1,
            });
            if (imgs.length > 0) {
              body.generated_image_url = imgs[0].url;
              await log(runId, progress, "调用 gpt-image-2 图生图", "done", "新图已生成");
              outputTitle = "🖼️ AI 编辑图片";
            } else {
              imageGenFailed = true;
            }
          }
        } catch (e) {
          imageGenFailed = true;
          await log(runId, progress, "调用 gpt-image-2 图生图", "failed", (e as Error).message);
        }
      } else if (patchBody.image_prompt && patchBody.image_prompt.trim()) {
        imageRequired = true;
        await log(runId, progress, "调用 gpt-image-2 文生图", "running");
        try {
          const imgs = await llmGenerateImage({
            prompt: patchBody.image_prompt,
            size: "1024x1024",
            n: 1,
          });
          if (imgs.length > 0) {
            body.generated_image_url = imgs[0].url;
            await log(runId, progress, "调用 gpt-image-2 文生图", "done", "图片已生成");
            outputTitle = "🖼️ AI 生成图片";
          } else {
            imageGenFailed = true;
          }
        } catch (e) {
          imageGenFailed = true;
          await log(runId, progress, "调用 gpt-image-2 文生图", "failed", (e as Error).message);
        }
      }

      // If the plan required an image but generation failed, abort the run
      // (don't create a half-output and mark the run as succeeded).
      if (imageRequired && imageGenFailed) {
        await updateAgentRun(runId, {
          status: "failed",
          error: "图片生成失败，可点击重新生成重试",
          finishedAt: nowIso(),
          progress,
        }).catch(() => {});
        return;
      }
    }
    await log(runId, progress, "后处理", "done");

    // Step 6: Reviewer — 审查产物
    await log(runId, progress, "🔍 Reviewer 审查", "running");
    const reviewer = await withConfiguredModel(getBuiltInAgentByRole("reviewer") ?? agent);
    const revStep: RunStep = {
      id: genRunStepId(),
      role: "reviewer",
      status: "running",
      started_at: nowIso(),
      input: { artifact: body } as never,
    };
    await logStep(runId, steps, revStep);

    try {
      const revResult = await llmGenerateObject({
        model: reviewer.model,
        system: reviewer.system_prompt,
        messages: [
          {
            role: "user",
            content: `计划: ${JSON.stringify(plan)}\n\n产物: ${JSON.stringify(body).slice(0, 2000)}`,
          },
        ] as never,
        schema: reviewerSchema,
        temperature: reviewer.temperature ?? 0.3,
      });
      const verdict = revResult.object as ReviewVerdict;
      revStep.output = verdict as never;
      revStep.status = "done";
      revStep.finished_at = nowIso();
      revStep.note = `${verdict.passed ? "通过" : "不通过"} (${verdict.score}/10)`;
      await logStep(runId, steps, revStep);
      await log(runId, progress, "🔍 Reviewer 审查", "done",
        `${verdict.passed ? "✅ 通过" : "❌ 不通过"} (${verdict.score}/10)`);
    } catch (e) {
      revStep.status = "failed";
      revStep.note = (e as Error).message;
      await logStep(runId, steps, revStep);
      await log(runId, progress, "🔍 Reviewer 审查", "failed", (e as Error).message);
    }

    // Step 7: 创建 Output 记录
    await log(runId, progress, "保存结果", "running");
    const content: OutputContent = {
      summary: body.summary ?? "",
      body: body as Record<string, unknown>,
      markdown: "",
      suggested_relations: [],
      suggested_annotations: [],
    };
    const output = createOutput({
      canvasId,
      agentRunId: runId,
      source: {
        selection_id: selectionId,
        annotation_id: triggerAnnotation?.id,
        agent_id: agent.id,
        context_ref_ids: ctx.selection.objects.map((o) => o.id),
      },
      type: outputType,
      title: outputTitle,
      content,
    });
    const created = await createOutputRecord(output);

    // Step 8: 等待用户确认产物
    await log(runId, progress, "⏳ 等待产物确认", "done", "用户可插入画布或重新生成");
    await updateAgentRun(runId, {
      status: "awaiting_confirmation",
      progress: [...progress],
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await log(runId, progress, "执行失败", "failed", errMsg);
    await updateAgentRun(runId, {
      status: "failed",
      error: errMsg,
      finishedAt: nowIso(),
      progress: [...progress],
    });
    throw err;
  }
}
