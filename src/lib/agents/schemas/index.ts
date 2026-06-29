// Output Schema Registry.
//
// Each OutputType has a Zod schema that defines its structured `body`.
// The Agent runtime calls `generateObject({ schema })` to get typed output.
// Schemas are registered at module load time so the registry is populated
// by the time any API route uses it.

import { z } from "zod";
import type { OutputType } from "@/lib/dsl/types";

export interface OutputSchemaDef {
  id: string;
  type: OutputType;
  description: string;
  zod: z.ZodType;
}

const registry = new Map<string, OutputSchemaDef>();

export function registerOutputSchema(def: OutputSchemaDef): void {
  registry.set(def.id, def);
}

export function getOutputSchema(id: string): OutputSchemaDef {
  const entry = registry.get(id);
  if (!entry) throw new Error(`Output schema not found: ${id}`);
  return entry;
}

export function listOutputSchemas(): OutputSchemaDef[] {
  return [...registry.values()];
}

// ────────────────────────────────────────────────────────────────
// Per-type body schemas
// ────────────────────────────────────────────────────────────────

// Product Agent outputs

export const requirementSpecBodySchema = z.object({
  background: z.string().describe("需求背景"),
  objectives: z.array(z.string()).describe("核心目标"),
  scope: z.string().describe("功能范围"),
  user_scenarios: z.array(
    z.object({
      name: z.string(),
      steps: z.array(z.string()),
    }),
  ).describe("用户场景"),
  functional_requirements: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      priority: z.enum(["P0", "P1", "P2"]),
    }),
  ).describe("功能需求列表"),
  non_functional_requirements: z.array(z.string()).optional().describe("非功能需求"),
});

export const userStoryListBodySchema = z.object({
  stories: z.array(
    z.object({
      id: z.string(),
      as_a: z.string().describe("作为一个..."),
      i_want: z.string().describe("我想要..."),
      so_that: z.string().describe("以便..."),
      acceptance_criteria: z.array(z.string()),
      priority: z.enum(["P0", "P1", "P2"]),
    }),
  ),
});

export const userFlowBodySchema = z.object({
  entry: z.string().describe("入口"),
  steps: z.array(
    z.object({
      step: z.string(),
      actor: z.string(),
      action: z.string(),
      expected_result: z.string(),
    }),
  ),
  exit: z.string().describe("出口"),
  branches: z.array(
    z.object({
      condition: z.string(),
      flow: z.string().describe("分支流程描述"),
    }),
  ).optional(),
});

export const gapAnalysisBodySchema = z.object({
  covered: z.array(z.string()).describe("已覆盖的场景"),
  missing: z.array(
    z.object({
      description: z.string(),
      severity: z.enum(["high", "medium", "low"]),
      recommendation: z.string(),
    }),
  ).describe("遗漏的场景"),
  contradictions: z.array(
    z.object({
      a: z.string(),
      b: z.string(),
      note: z.string(),
    }),
  ).optional(),
});

// Architecture Agent outputs

export const architectureBodySchema = z.object({
  overview: z.string().describe("架构总览"),
  components: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      responsibility: z.string().describe("职责"),
      tech: z.string().describe("技术选型"),
      interfaces: z.array(z.string()).describe("对外接口"),
    }),
  ).describe("组件列表"),
  data_flow: z.string().describe("数据流描述"),
  deployment: z.string().describe("部署方案"),
  tradeoffs: z.array(
    z.object({
      decision: z.string(),
      rationale: z.string(),
      cost: z.string(),
    }),
  ).describe("技术取舍"),
});

export const moduleBreakdownBodySchema = z.object({
  modules: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      responsibility: z.string(),
      dependencies: z.array(z.string()).describe("依赖的其他模块 id"),
      public_api: z.array(z.string()),
    }),
  ),
});

export const dependencyMapBodySchema = z.object({
  nodes: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      type: z.enum(["service", "database", "cache", "queue", "external"]),
    }),
  ),
  edges: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      type: z.enum(["depends_on", "calls", "reads", "writes", "subscribes"]),
      label: z.string().optional(),
    }),
  ),
});

export const tradeoffAnalysisBodySchema = z.object({
  options: z.array(
    z.object({
      name: z.string(),
      pros: z.array(z.string()),
      cons: z.array(z.string()),
      cost: z.string().describe("成本评估"),
      risk: z.string().describe("风险评估"),
    }),
  ),
  recommendation: z.string().describe("推荐方案"),
  rationale: z.string().describe("推荐理由"),
});

// Review Agent outputs

export const riskListBodySchema = z.object({
  risks: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      severity: z.enum(["critical", "high", "medium", "low"]),
      probability: z.enum(["high", "medium", "low"]),
      description: z.string(),
      mitigation: z.string().describe("缓解方案"),
    }),
  ),
  summary: z.string(),
});

export const contradictionListBodySchema = z.object({
  contradictions: z.array(
    z.object({
      id: z.string(),
      a: z.string().describe("命题 A"),
      b: z.string().describe("命题 B (与 A 矛盾)"),
      note: z.string().describe("矛盾说明"),
      resolution: z.string().describe("建议解决方案"),
    }),
  ),
});

export const missingCaseListBodySchema = z.object({
  missing_cases: z.array(
    z.object({
      id: z.string(),
      description: z.string(),
      why_important: z.string(),
      suggested_action: z.string(),
    }),
  ),
});

export const reviewReportBodySchema = z.object({
  verdict: z.enum(["approve", "approve_with_concerns", "reject"]).describe("总体结论"),
  strengths: z.array(z.string()).describe("亮点"),
  concerns: z.array(z.string()).describe("关注点"),
  must_fix: z.array(
    z.object({
      issue: z.string(),
      location: z.string().describe("问题位置"),
      suggestion: z.string(),
    }),
  ).describe("必须修复"),
  nice_to_have: z.array(z.string()).optional(),
  follow_ups: z.array(z.string()).describe("后续追问建议"),
});

// Design Agent output — the LLM produces a prompt; the runner then calls
// the image API and fills in the `generated_images` field afterwards.

export const imageGenerationBodySchema = z.object({
  prompt: z.string().describe("发给图像生成模型的完整 Prompt（英文为主）"),
  style_hint: z.string().describe("给用户看的风格说明（中文）"),
  size: z.enum(["1024x1024", "512x512", "256x256"]).describe("图像尺寸"),
  n: z.number().int().min(1).max(4).describe("生成数量").default(1),
  // The runner fills this in after the image API call succeeds.
  generated_images: z.array(
    z.object({
      url: z.string().describe("本地图片 URL"),
      remote_url: z.string().optional(),
      revised_prompt: z.string().optional(),
    }),
  ).optional().describe("生成的图片列表（由 runner 填充）"),
});

// ────────────────────────────────────────────────────────────────
// General Agent output — a canvas patch (shapes + optional image prompt)
// ────────────────────────────────────────────────────────────────

export const canvasPatchBodySchema = z.object({
  summary: z.string().describe("一句话说明你生成了什么"),
  shapes: z.array(
    z.object({
      kind: z.enum(["text", "rect", "ellipse"]).describe("形状类型"),
      x: z.number().describe("画布 x 坐标"),
      y: z.number().describe("画布 y 坐标"),
      w: z.number().describe("宽度").default(200),
      h: z.number().describe("高度").default(80),
      text: z.string().optional().describe("形状内文字（text 必填，rect/ellipse 可选）"),
    }),
  ).describe("要插入画布的形状列表（流程图节点、文本块等）"),
  arrows: z.array(
    z.object({
      from: z.number().describe("起点 shape 的索引（shapes 数组的下标）"),
      to: z.number().describe("终点 shape 的索引"),
      label: z.string().optional().describe("箭头标签"),
    }),
  ).describe("形状之间的连线").default([]),
  image_prompt: z.string().optional().describe("如果需要生成图片，写英文 prompt；不需要则为空"),
  image_style: z.string().optional().describe("图片风格说明（中文）"),
});

// ────────────────────────────────────────────────────────────────
// Diagram output — Mermaid code that gets rendered to SVG
// ────────────────────────────────────────────────────────────────

export const diagramBodySchema = z.object({
  summary: z.string().describe("一句话说明你生成了什么图"),
  mermaid_code: z.string().describe("Mermaid 语法代码（如 graph TD\\n  A[下单]-->B[支付]）"),
  diagram_type: z.enum(["flowchart", "sequence", "class", "state", "er", "mindmap", "gantt", "pie"]).describe("图表类型"),
});

// ────────────────────────────────────────────────────────────────
// Registration
// ────────────────────────────────────────────────────────────────

export function registerAllOutputSchemas() {
  registerOutputSchema({
    id: "requirement_spec",
    type: "requirement_spec",
    description: "产品需求规格说明",
    zod: requirementSpecBodySchema,
  });
  registerOutputSchema({
    id: "user_story_list",
    type: "user_story_list",
    description: "用户故事列表",
    zod: userStoryListBodySchema,
  });
  registerOutputSchema({
    id: "user_flow",
    type: "user_flow",
    description: "用户流程",
    zod: userFlowBodySchema,
  });
  registerOutputSchema({
    id: "gap_analysis",
    type: "gap_analysis",
    description: "需求缺口分析",
    zod: gapAnalysisBodySchema,
  });
  registerOutputSchema({
    id: "architecture",
    type: "architecture",
    description: "系统架构方案",
    zod: architectureBodySchema,
  });
  registerOutputSchema({
    id: "module_breakdown",
    type: "module_breakdown",
    description: "模块拆分",
    zod: moduleBreakdownBodySchema,
  });
  registerOutputSchema({
    id: "dependency_map",
    type: "dependency_map",
    description: "依赖关系图",
    zod: dependencyMapBodySchema,
  });
  registerOutputSchema({
    id: "tradeoff_analysis",
    type: "tradeoff_analysis",
    description: "技术取舍分析",
    zod: tradeoffAnalysisBodySchema,
  });
  registerOutputSchema({
    id: "risk_list",
    type: "risk_list",
    description: "风险列表",
    zod: riskListBodySchema,
  });
  registerOutputSchema({
    id: "contradiction_list",
    type: "contradiction_list",
    description: "矛盾点列表",
    zod: contradictionListBodySchema,
  });
  registerOutputSchema({
    id: "missing_case_list",
    type: "missing_case_list",
    description: "遗漏场景列表",
    zod: missingCaseListBodySchema,
  });
  registerOutputSchema({
    id: "review_report",
    type: "review_report",
    description: "评审报告",
    zod: reviewReportBodySchema,
  });
  registerOutputSchema({
    id: "image_generation",
    type: "image_generation",
    description: "图片生成结果",
    zod: imageGenerationBodySchema,
  });
  registerOutputSchema({
    id: "canvas_patch",
    type: "canvas_patch",
    description: "画布补丁：形状 + 连线 + 可选图片",
    zod: canvasPatchBodySchema,
  });
  registerOutputSchema({
    id: "diagram",
    type: "diagram",
    description: "Mermaid 图表代码（流程图/架构图/时序图等）",
    zod: diagramBodySchema,
  });
}

// Auto-register on first import
registerAllOutputSchemas();
