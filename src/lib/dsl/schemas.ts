// Zod schemas for the Canvas DSL.
// These schemas are the single source of truth for runtime validation:
//   - API request/response bodies
//   - Prisma JSON field parsing (SQLite stores JSON as String)
//   - LLM structured output (Agent runtime)
//
// Type inference flows: schemas -> z.infer -> exported types in `types.ts`.
// To keep both files manageable, the explicit interfaces in `types.ts` are
// validated against the inferred types via unit tests.

import { z } from "zod";
import {
  AGENT_ROLES,
  AGENT_RUN_STATUSES,
  ANNOTATION_ANCHOR_TYPES,
  ANNOTATION_INTENT_TYPES,
  ANNOTATION_STATUSES,
  ANNOTATION_TARGET_SCOPES,
  OBJECT_TYPES,
  OUTPUT_INSERT_STRATEGIES,
  OUTPUT_STATUSES,
  OUTPUT_TYPES,
  REGION_STATUSES,
  RELATION_TYPES,
  RUN_PROGRESS_STATUSES,
  RUN_PROGRESS_STEPS,
  SHAPE_TYPES,
} from "./constants";

// ────────────────────────────────────────────────────────────────
// Geometry
// ────────────────────────────────────────────────────────────────

export const bboxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});

export const positionSchema = bboxSchema.extend({
  rotation: z.number().optional(),
});

// ────────────────────────────────────────────────────────────────
// Object content (discriminated union by `kind`)
// ────────────────────────────────────────────────────────────────

export const objectTextContentSchema = z.object({
  kind: z.literal("text"),
  text: z.string(),
  format: z.enum(["plain", "markdown"]).optional(),
});

export const objectRichTextContentSchema = z.object({
  kind: z.literal("rich_text"),
  markdown: z.string(),
  html: z.string().optional(),
  json: z.record(z.string(), z.unknown()).optional(),
  plain_text: z.string().optional(),
});

export const objectImageContentSchema = z.object({
  kind: z.literal("image"),
  url: z.string().min(1).describe("图片 URL — 可以是绝对 URL 或相对路径（如 /uploads/xxx.png）"),
  width: z.number().positive(),
  height: z.number().positive(),
  alt: z.string().optional(),
});

export const objectCodeContentSchema = z.object({
  kind: z.literal("code"),
  language: z.string(),
  code: z.string(),
});

export const objectDiagramNodeContentSchema = z.object({
  kind: z.literal("diagram_node"),
  node_type: z.string(),
  props: z.record(z.string(), z.unknown()),
});

export const objectFileContentSchema = z.object({
  kind: z.literal("file"),
  filename: z.string(),
  url: z.string().url(),
  mime: z.string(),
  size: z.number().nonnegative(),
});

export const objectOutputContentSchema = z.object({
  kind: z.literal("output"),
  output_id: z.string(),
  rendered_summary: z.string(),
});

export const objectShapeContentSchema = z.object({
  kind: z.literal("shape"),
  shape_type: z.enum(SHAPE_TYPES),
  props: z.record(z.string(), z.unknown()),
});

export const objectDiagramContentSchema = z.object({
  kind: z.literal("diagram"),
  mermaid_code: z.string(),
  diagram_type: z.string().optional(),
  summary: z.string().optional(),
  nodes: z.array(z.object({
    id: z.string(),
    label: z.string(),
    type: z.string().optional(),
  })).optional(),
  edges: z.array(z.object({
    from: z.string(),
    to: z.string(),
    label: z.string().optional(),
  })).optional(),
});

export const objectContentSchema = z.discriminatedUnion("kind", [
  objectTextContentSchema,
  objectRichTextContentSchema,
  objectImageContentSchema,
  objectCodeContentSchema,
  objectDiagramNodeContentSchema,
  objectFileContentSchema,
  objectOutputContentSchema,
  objectShapeContentSchema,
  objectDiagramContentSchema,
]);

export const objectStyleSchema = z.object({
  fill: z.string().optional(),
  stroke: z.string().optional(),
  strokeWidth: z.number().nonnegative().optional(),
  fontSize: z.number().positive().optional(),
  fontFamily: z.string().optional(),
  color: z.string().optional(),
  opacity: z.number().min(0).max(1).optional(),
});

export const objectMetadataSchema = z.object({
  created_by: z.string(),
  source_output_id: z.string().optional(),
  source_agent_run_id: z.string().optional(),
  tags: z.array(z.string()).optional(),
}).catchall(z.unknown());

export const canvasObjectSchema = z.object({
  id: z.string(),
  canvas_id: z.string(),
  type: z.enum(OBJECT_TYPES),
  title: z.string(),
  content: objectContentSchema,
  position: positionSchema,
  style: objectStyleSchema.optional(),
  metadata: objectMetadataSchema,
  created_at: z.string(),
  updated_at: z.string(),
});

// ────────────────────────────────────────────────────────────────
// Region
// ────────────────────────────────────────────────────────────────

export const regionStyleSchema = z.object({
  fill: z.string().optional(),
  stroke: z.string().optional(),
  strokeWidth: z.number().nonnegative().optional(),
  label_color: z.string().optional(),
  opacity: z.number().min(0).max(1).optional(),
});

export const regionMetadataSchema = z.object({
  status: z.enum(REGION_STATUSES),
  color: z.string().optional(),
}).catchall(z.unknown());

export const regionSchema = z.object({
  id: z.string(),
  canvas_id: z.string(),
  title: z.string(),
  member_object_ids: z.array(z.string()),
  member_region_ids: z.array(z.string()),
  position: positionSchema,
  style: regionStyleSchema.optional(),
  metadata: regionMetadataSchema,
  created_at: z.string(),
  updated_at: z.string(),
});

// ────────────────────────────────────────────────────────────────
// Relation
// ────────────────────────────────────────────────────────────────

export const relationSchema = z.object({
  id: z.string(),
  canvas_id: z.string(),
  from_object_id: z.string(),
  to_object_id: z.string(),
  type: z.enum(RELATION_TYPES),
  label: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  created_at: z.string(),
});

// ────────────────────────────────────────────────────────────────
// Annotation
// ────────────────────────────────────────────────────────────────

export const annotationAnchorWholeSchema = z.object({
  type: z.literal("whole"),
  value: z.null(),
});

export const annotationAnchorBBoxSchema = z.object({
  type: z.literal("bbox"),
  value: bboxSchema,
});

export const annotationAnchorTextRangeSchema = z.object({
  type: z.literal("text_range"),
  value: z.object({
    start: z.number().nonnegative(),
    end: z.number().nonnegative(),
  }),
});

export const annotationAnchorSchema = z.discriminatedUnion("type", [
  annotationAnchorWholeSchema,
  annotationAnchorBBoxSchema,
  annotationAnchorTextRangeSchema,
]);

export const annotationTargetSchema = z.object({
  scope: z.enum(ANNOTATION_TARGET_SCOPES),
  ids: z.array(z.string()),
  anchor: annotationAnchorSchema.optional(),
});

export const annotationIntentSchema = z.object({
  type: z.enum(ANNOTATION_INTENT_TYPES),
  text: z.string().min(1),
  detected_by: z.enum(["user", "auto"]).optional(),
  confidence: z.number().min(0).max(1).optional(),
});

export const annotationSchema = z.object({
  id: z.string(),
  canvas_id: z.string(),
  target: annotationTargetSchema,
  intent: annotationIntentSchema,
  status: z.enum(ANNOTATION_STATUSES),
  persistent: z.boolean(),
  created_by: z.string(),
  resolved_by_agent_run_id: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  created_at: z.string(),
  updated_at: z.string(),
});

// ────────────────────────────────────────────────────────────────
// Selection snapshot
// ────────────────────────────────────────────────────────────────

export const imageRegionRefSchema = z.object({
  object_id: z.string(),
  bbox: bboxSchema,
});

export const selectionSnapshotDataSchema = z.object({
  objects: z.array(canvasObjectSchema),
  regions: z.array(regionSchema),
  relations: z.array(relationSchema),
  annotations: z.array(annotationSchema),
});

export const selectionSnapshotSchema = z.object({
  id: z.string(),
  canvas_id: z.string(),
  object_ids: z.array(z.string()),
  region_ids: z.array(z.string()),
  annotation_ids: z.array(z.string()),
  image_regions: z.array(imageRegionRefSchema),
  snapshot: selectionSnapshotDataSchema,
  created_at: z.string(),
});

// ────────────────────────────────────────────────────────────────
// Output
// ────────────────────────────────────────────────────────────────

export const outputSourceSchema = z.object({
  selection_id: z.string(),
  annotation_id: z.string().optional(),
  agent_id: z.string(),
  context_ref_ids: z.array(z.string()),
});

export const suggestedRelationSchema = z.object({
  from_object_id: z.string(),
  to_object_id: z.string(),
  type: z.enum(RELATION_TYPES),
  label: z.string().optional(),
});

export const suggestedAnnotationSchema = z.object({
  target_scope: z.enum(ANNOTATION_TARGET_SCOPES),
  target_ids: z.array(z.string()),
  intent_type: z.enum(ANNOTATION_INTENT_TYPES),
  text: z.string(),
  persistent: z.boolean().optional(),
});

export const outputContentSchema = z.object({
  summary: z.string(),
  body: z.record(z.string(), z.unknown()),
  markdown: z.string(),
  suggested_relations: z.array(suggestedRelationSchema).optional(),
  suggested_annotations: z.array(suggestedAnnotationSchema).optional(),
});

export const outputSchema = z.object({
  id: z.string(),
  canvas_id: z.string(),
  agent_run_id: z.string(),
  source: outputSourceSchema,
  type: z.enum(OUTPUT_TYPES),
  title: z.string(),
  content: outputContentSchema,
  status: z.enum(OUTPUT_STATUSES),
  parent_output_id: z.string().optional(),
  relations_generated: z.array(z.string()).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  created_at: z.string(),
  updated_at: z.string(),
});

// ────────────────────────────────────────────────────────────────
// Agent profile
// ────────────────────────────────────────────────────────────────

export const agentProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(AGENT_ROLES),
  description: z.string(),
  capabilities: z.array(z.string()),
  input_types: z.array(z.enum(OBJECT_TYPES)),
  output_types: z.array(z.enum(OUTPUT_TYPES)),
  default_actions: z.array(z.string()),
  system_prompt: z.string(),
  output_schema_id: z.string(),
  model: z.string(),
  temperature: z.number().min(0).max(2).optional(),
  max_context_tokens: z.number().positive().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  created_at: z.string(),
  updated_at: z.string(),
});

// ────────────────────────────────────────────────────────────────
// AgentRun
// ────────────────────────────────────────────────────────────────

export const usedContextRefSchema = z.object({
  kind: z.enum(["object", "region", "annotation", "relation", "constraint"]),
  id: z.string(),
  label: z.string(),
});

export const agentUnderstandingSchema = z.object({
  task: z.string(),
  goal: z.string(),
  constraints: z.array(z.string()),
  used_context: z.array(usedContextRefSchema),
  expected_output: z.array(z.string()),
  model_generated_at: z.string(),
});

export const agentContextSummarySchema = z.object({
  object_count: z.number().nonnegative(),
  region_count: z.number().nonnegative(),
  annotation_count: z.number().nonnegative(),
  relation_count: z.number().nonnegative(),
  persistent_constraints: z.array(z.string()),
  token_estimate: z.number().nonnegative(),
});

export const runProgressEntrySchema = z.object({
  step: z.string(),
  status: z.enum(RUN_PROGRESS_STATUSES),
  started_at: z.string(),
  finished_at: z.string().optional(),
  note: z.string().optional(),
});

export const runStepSchema = z.object({
  id: z.string(),
  role: z.enum(["planner", "generator", "reviewer"]),
  status: z.enum(["pending", "running", "done", "failed"]),
  started_at: z.string(),
  finished_at: z.string().optional(),
  input: z.record(z.unknown()).optional(),
  output: z.record(z.unknown()).optional(),
  note: z.string().optional(),
  parent_step_id: z.string().optional(),
  iteration: z.number().optional(),
});

export const executionPlanSchema = z.object({
  goal: z.string(),
  mode: z.enum(["text", "diagram", "image"]),
  steps: z.array(z.object({
    action: z.string(),
    target: z.string(),
    detail: z.string().optional(),
  })),
  notes: z.string().optional(),
});

export const agentRunSchema = z.object({
  id: z.string(),
  canvas_id: z.string(),
  agent_id: z.string(),
  selection_id: z.string(),
  annotation_id: z.string().optional(),
  understanding: agentUnderstandingSchema.optional(),
  context_summary: agentContextSummarySchema.optional(),
  status: z.enum(AGENT_RUN_STATUSES),
  progress: z.array(runProgressEntrySchema),
  steps: z.array(runStepSchema),
  plan: executionPlanSchema.optional(),
  error: z.string().optional(),
  started_at: z.string().optional(),
  finished_at: z.string().optional(),
  output_id: z.string().optional(),
  created_at: z.string(),
  updated_at: z.string(),
});

// ────────────────────────────────────────────────────────────────
// Canvas top-level
// ────────────────────────────────────────────────────────────────

export const canvasMetadataSchema = z.object({
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  cover_color: z.string().optional(),
}).catchall(z.unknown());

export const canvasDslSchema = z.object({
  id: z.string(),
  title: z.string(),
  owner_id: z.string(),
  version: z.number().nonnegative(),
  metadata: canvasMetadataSchema,
  objects: z.array(canvasObjectSchema),
  regions: z.array(regionSchema),
  relations: z.array(relationSchema),
  annotations: z.array(annotationSchema),
  selections: z.array(selectionSnapshotSchema),
  outputs: z.array(outputSchema),
  agent_runs: z.array(agentRunSchema),
  created_at: z.string(),
  updated_at: z.string(),
});

// ────────────────────────────────────────────────────────────────
// Convenience re-exports
// ────────────────────────────────────────────────────────────────

export const outputInsertStrategySchema = z.enum(OUTPUT_INSERT_STRATEGIES);
