// Agent understanding generator.
//
// Before executing a task, the agent produces a structured "understanding"
// that the user must confirm. This prevents black-box execution and lets the
// user correct the agent's interpretation.

import { z } from "zod";
import { llmGenerateObject } from "@/lib/llm/client";
import type { AgentUnderstanding, Annotation } from "@/lib/dsl/types";
import type { BuiltContext } from "@/lib/context/builder";
import { nowIso } from "@/lib/utils/cn";

const understandingSchema = z.object({
  task: z.string().describe("一句话描述 Agent 即将执行的任务"),
  goal: z.string().describe("任务目标"),
  constraints: z.array(z.string()).describe("识别出的约束"),
  used_context: z.array(
    z.object({
      kind: z.enum(["object", "region", "annotation", "relation", "constraint"]).catch("object"),
      id: z.string().catch(""),
      label: z.string().catch(""),
    }),
  ).describe("即将使用的上下文"),
  expected_output: z.array(z.string()).describe("预期输出的组成部分"),
});

const UNDERSTANDING_SYSTEM_PROMPT = `你是一个任务理解助手。用户即将让一个专属 Agent 执行任务，你的职责是：
1. 阅读用户选中的内容和批注
2. 理解 Agent 的角色和能力
3. 用结构化方式总结你对任务的理解，让用户确认后再执行

要求：
- task 是一句话描述，不要超过 30 字
- goal 是任务目标，不要超过 50 字
- constraints 是你从持久约束和批注中识别出的限制
- used_context 列出即将参与任务的对象/区域/批注/关系/约束，每项给一个简短 label
- expected_output 是预期输出包含哪些部分（如"架构图"、"风险列表"）
- 用简体中文输出`;

export async function buildUnderstanding(
  ctx: BuiltContext,
  agentName: string,
  agentDescription: string,
  annotation?: Annotation,
): Promise<AgentUnderstanding> {
  const userPrompt = buildUnderstandingPrompt(ctx, agentName, agentDescription, annotation);

  const { object } = await llmGenerateObject({
    system: UNDERSTANDING_SYSTEM_PROMPT,
    messages: [{ role: "user", content: userPrompt }],
    schema: understandingSchema,
    temperature: 0.3,
  });

  return {
    ...object,
    model_generated_at: nowIso(),
  } as AgentUnderstanding;
}

function buildUnderstandingPrompt(
  ctx: BuiltContext,
  agentName: string,
  agentDescription: string,
  annotation?: Annotation,
): string {
  const sections: string[] = [];

  sections.push(`# Agent 信息\n名称: ${agentName}\n职责: ${agentDescription}`);

  sections.push(`# 任务\n动作: ${ctx.task.action}\n指令: ${ctx.task.instruction || "(用户未填，请基于选中的内容推断)"}`);

  if (annotation) {
    sections.push(`# 触发批注\n类型: ${annotation.intent.type}\n内容: ${annotation.intent.text}\n持久: ${annotation.persistent ? "是" : "否"}`);
  }

  if (ctx.selection.objects.length > 0) {
    const list = ctx.selection.objects.map((o, i) =>
      `${i + 1}. [${o.id}] ${o.title} (${o.type})`,
    );
    sections.push(`# 选中对象\n${list.join("\n")}`);
  }

  if (ctx.selection.regions.length > 0) {
    const list = ctx.selection.regions.map((r) => `- [${r.id}] ${r.title}`);
    sections.push(`# 所属区域\n${list.join("\n")}`);
  }

  if (ctx.active_annotations.length > 0) {
    const list = ctx.active_annotations.map((a) =>
      `- [${a.intent.type}] ${a.intent.text}`,
    );
    sections.push(`# 相关批注\n${list.join("\n")}`);
  }

  if (ctx.persistent_constraints.length > 0) {
    const list = ctx.persistent_constraints.map((a) => `- ${a.intent.text}`);
    sections.push(`# 持久约束\n${list.join("\n")}`);
  }

  if (ctx.relations.length > 0) {
    const list = ctx.relations.map((r) =>
      `- ${r.from_object_id} --${r.type}--> ${r.to_object_id}`,
    );
    sections.push(`# 关系\n${list.join("\n")}`);
  }

  sections.push(`# 输出 schema\n${ctx.output_schema.id} — ${ctx.output_schema.description}`);

  sections.push(`请基于以上信息，结构化地总结你对这次任务的理解。`);

  return sections.join("\n\n");
}
