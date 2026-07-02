// Canvas DSL constants & enums.
// All enumerations are declared as `as const` tuples so Zod can derive literal
// unions from them and TypeScript can narrow exhaustively.

// ────────────────────────────────────────────────────────────────
// Object
// ────────────────────────────────────────────────────────────────

export const OBJECT_TYPES = [
  "text",
  "rich_text",
  "image",
  "diagram_node",
  "code",
  "file",
  "output",
  "shape",
  "diagram",
] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

export const SHAPE_TYPES = ["rect", "ellipse", "line"] as const;
export type ShapeType = (typeof SHAPE_TYPES)[number];

// ────────────────────────────────────────────────────────────────
// Region
// ────────────────────────────────────────────────────────────────

export const REGION_STATUSES = ["draft", "active", "archived"] as const;
export type RegionStatus = (typeof REGION_STATUSES)[number];

// ────────────────────────────────────────────────────────────────
// Relation
// ────────────────────────────────────────────────────────────────

export const RELATION_TYPES = [
  "connects_to",
  "depends_on",
  "contains",
  "references",
  "generates",
  "modifies",
  "conflicts_with",
  "derived_from",
] as const;
export type RelationType = (typeof RELATION_TYPES)[number];

// ────────────────────────────────────────────────────────────────
// Annotation
// ────────────────────────────────────────────────────────────────

export const ANNOTATION_INTENT_TYPES = [
  "goal",
  "constraint",
  "idea",
  "task",
  "question",
  "comment",
] as const;
export type AnnotationIntentType = (typeof ANNOTATION_INTENT_TYPES)[number];

export const ANNOTATION_STATUSES = [
  "pending",
  "running",
  "done",
  "ignored",
  "failed",
] as const;
export type AnnotationStatus = (typeof ANNOTATION_STATUSES)[number];

export const ANNOTATION_TARGET_SCOPES = [
  "object",
  "region",
  "selection",
  "image_region",
  "canvas",
] as const;
export type AnnotationTargetScope = (typeof ANNOTATION_TARGET_SCOPES)[number];

export const ANNOTATION_ANCHOR_TYPES = ["whole", "bbox", "text_range"] as const;
export type AnnotationAnchorType = (typeof ANNOTATION_ANCHOR_TYPES)[number];

// ────────────────────────────────────────────────────────────────
// Output
// ────────────────────────────────────────────────────────────────

export const OUTPUT_TYPES = [
  // Product Agent
  "requirement_spec",
  "user_story_list",
  "user_flow",
  "gap_analysis",
  // Architecture Agent
  "architecture",
  "module_breakdown",
  "dependency_map",
  "tradeoff_analysis",
  // Review Agent
  "risk_list",
  "contradiction_list",
  "missing_case_list",
  "review_report",
  // Design Agent
  "image_generation",
  // General Agent
  "canvas_patch",
  "diagram",
] as const;
export type OutputType = (typeof OUTPUT_TYPES)[number];

export const OUTPUT_STATUSES = [
  "draft",
  "accepted",
  "rejected",
  "inserted",
  "superseded",
] as const;
export type OutputStatus = (typeof OUTPUT_STATUSES)[number];

// ────────────────────────────────────────────────────────────────
// Agent
// ────────────────────────────────────────────────────────────────

export const AGENT_ROLES = [
  "general",
  "planner",
  "generator",
  "reviewer",
  "product",
  "architecture",
  "review",
  "design",
  "writing",
  "research",
] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

// ────────────────────────────────────────────────────────────────
// AgentRun
// ────────────────────────────────────────────────────────────────

export const AGENT_RUN_STATUSES = [
  "pending",
  "confirmed",
  "running",
  "planning",
  "awaiting_plan_confirmation",
  "executing",
  "reviewing",
  "awaiting_confirmation",
  "succeeded",
  "failed",
  "cancelled",
] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export const RUN_PROGRESS_STEPS = [
  "读取上下文",
  "分析目标与约束",
  "生成方案",
  "结构化输出",
  "完成",
] as const;
export type RunProgressStep = (typeof RUN_PROGRESS_STEPS)[number];

export const RUN_PROGRESS_STATUSES = [
  "pending",
  "running",
  "done",
  "failed",
] as const;
export type RunProgressStatus = (typeof RUN_PROGRESS_STATUSES)[number];

// ────────────────────────────────────────────────────────────────
// Output insertion strategy
// ────────────────────────────────────────────────────────────────

export const OUTPUT_INSERT_STRATEGIES = [
  "branch", // 插入原对象右侧，形成分支
  "replace", // 替换原对象
  "region", // 插入指定 Region
  "new_region", // 新建 Region 并插入
] as const;
export type OutputInsertStrategy = (typeof OUTPUT_INSERT_STRATEGIES)[number];

// ────────────────────────────────────────────────────────────────
// ID prefixes
// ────────────────────────────────────────────────────────────────

export const ID_PREFIXES = {
  canvas: "canvas",
  object: "obj",
  region: "region",
  relation: "rel",
  annotation: "ann",
  selection: "sel",
  output: "out",
  agent: "agent",
  agentRun: "run",
  runStep: "step",
} as const;

export type IDPrefix = (typeof ID_PREFIXES)[keyof typeof ID_PREFIXES];

// ────────────────────────────────────────────────────────────────
// Default user (MVP: single-user)
// ────────────────────────────────────────────────────────────────

export const DEFAULT_USER_ID = "user_local";
