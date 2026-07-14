// Canvas DSL TypeScript types.
// Mirror of `schemas.ts` (Zod). The types are derived from the schemas to
// guarantee they stay in sync — see `types-from-schema.ts` re-export below.
//
// For readability, the explicit interfaces are written here, and the Zod
// schemas are inferred from a parallel shape. Both files are kept in lock-step
// by the unit tests in `__tests__/dsl.test.ts`.

import type {
  AgentRole,
  AgentRunStatus,
  AnnotationAnchorType,
  AnnotationIntentType,
  AnnotationStatus,
  AnnotationTargetScope,
  ObjectType,
  OutputInsertStrategy,
  OutputStatus,
  OutputType,
  RegionStatus,
  RelationType,
  RunProgressStatus,
  RunProgressStep,
  ShapeType,
} from "./constants";

// ────────────────────────────────────────────────────────────────
// Geometry
// ────────────────────────────────────────────────────────────────

export interface BBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Position extends BBox {
  rotation?: number;
}

// ────────────────────────────────────────────────────────────────
// Object
// ────────────────────────────────────────────────────────────────

export interface ObjectTextContent {
  kind: "text";
  text: string;
  format?: "plain" | "markdown";
}

export interface ObjectRichTextContent {
  kind: "rich_text";
  markdown: string;
  html?: string;
  json?: Record<string, unknown>;
  plain_text?: string;
}

export interface ObjectImageContent {
  kind: "image";
  url: string;
  width: number;
  height: number;
  alt?: string;
}

export interface ObjectCodeContent {
  kind: "code";
  language: string;
  code: string;
}

export interface ObjectDiagramNodeContent {
  kind: "diagram_node";
  node_type: string;
  props: Record<string, unknown>;
}

export interface ObjectFileContent {
  kind: "file";
  filename: string;
  url: string;
  mime: string;
  size: number;
}

export interface ObjectOutputContent {
  kind: "output";
  output_id: string;
  rendered_summary: string;
}

export interface ObjectDiagramContent {
  kind: "diagram";
  mermaid_code: string;
  diagram_type?: string;
  summary?: string;
  nodes?: Array<{ id: string; label: string; type?: string }>;
  edges?: Array<{ from: string; to: string; label?: string }>;
}

export interface ObjectShapeContent {
  kind: "shape";
  shape_type: ShapeType;
  props: Record<string, unknown>;
}

export type ObjectContent =
  | ObjectTextContent
  | ObjectRichTextContent
  | ObjectImageContent
  | ObjectCodeContent
  | ObjectDiagramNodeContent
  | ObjectFileContent
  | ObjectOutputContent
  | ObjectShapeContent
  | ObjectDiagramContent;

export interface ObjectStyle {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  fontSize?: number;
  fontFamily?: string;
  color?: string;
  opacity?: number;
}

export interface ObjectMetadata {
  created_by: string;
  source_output_id?: string;
  source_agent_run_id?: string;
  tags?: string[];
  [key: string]: unknown;
}

export interface CanvasObject {
  id: string;
  canvas_id: string;
  type: ObjectType;
  title: string;
  content: ObjectContent;
  position: Position;
  style?: ObjectStyle;
  metadata: ObjectMetadata;
  created_at: string;
  updated_at: string;
}

// ────────────────────────────────────────────────────────────────
// Region
// ────────────────────────────────────────────────────────────────

export interface RegionStyle {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  label_color?: string;
  opacity?: number;
}

export interface RegionMetadata {
  status: RegionStatus;
  color?: string;
  [key: string]: unknown;
}

export interface Region {
  id: string;
  canvas_id: string;
  title: string;
  member_object_ids: string[];
  member_region_ids: string[];
  position: Position;
  style?: RegionStyle;
  metadata: RegionMetadata;
  created_at: string;
  updated_at: string;
}

// ────────────────────────────────────────────────────────────────
// Relation
// ────────────────────────────────────────────────────────────────

export interface Relation {
  id: string;
  canvas_id: string;
  from_object_id: string;
  to_object_id: string;
  type: RelationType;
  label?: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

// ────────────────────────────────────────────────────────────────
// Selection (with snapshot)
// ────────────────────────────────────────────────────────────────

export interface ImageRegionRef {
  object_id: string;
  bbox: BBox;
}

export interface SelectionSnapshotData {
  objects: CanvasObject[];
  regions: Region[];
  relations: Relation[];
  annotations: Annotation[];
}

export interface SelectionSnapshot {
  id: string;
  canvas_id: string;
  object_ids: string[];
  region_ids: string[];
  annotation_ids: string[];
  image_regions: ImageRegionRef[];
  snapshot: SelectionSnapshotData;
  created_at: string;
}

// ────────────────────────────────────────────────────────────────
// Annotation
// ────────────────────────────────────────────────────────────────

export interface AnnotationAnchorWhole {
  type: "whole";
  value: null;
}

export interface AnnotationAnchorBBox {
  type: "bbox";
  value: BBox;
}

export interface AnnotationAnchorTextRange {
  type: "text_range";
  value: { start: number; end: number };
}

export type AnnotationAnchor =
  | AnnotationAnchorWhole
  | AnnotationAnchorBBox
  | AnnotationAnchorTextRange;

export interface AnnotationTarget {
  scope: AnnotationTargetScope;
  ids: string[];
  anchor?: AnnotationAnchor;
}

export interface AnnotationIntent {
  type: AnnotationIntentType;
  text: string;
  detected_by?: "user" | "auto";
  confidence?: number;
}

export interface Annotation {
  id: string;
  canvas_id: string;
  target: AnnotationTarget;
  intent: AnnotationIntent;
  status: AnnotationStatus;
  persistent: boolean;
  created_by: string;
  resolved_by_agent_run_id?: string;
  metadata?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

// ────────────────────────────────────────────────────────────────
// Output
// ────────────────────────────────────────────────────────────────

export interface OutputSource {
  selection_id: string;
  annotation_id?: string;
  agent_id: string;
  context_ref_ids: string[];
}

export interface SuggestedRelation {
  from_object_id: string;
  to_object_id: string;
  type: RelationType;
  label?: string;
}

export interface SuggestedAnnotation {
  target_scope: AnnotationTargetScope;
  target_ids: string[];
  intent_type: AnnotationIntentType;
  text: string;
  persistent?: boolean;
}

export interface OutputContent {
  summary: string;
  body: Record<string, unknown>;
  markdown: string;
  suggested_relations?: SuggestedRelation[];
  suggested_annotations?: SuggestedAnnotation[];
}

export interface Output {
  id: string;
  canvas_id: string;
  agent_run_id: string;
  source: OutputSource;
  type: OutputType;
  title: string;
  content: OutputContent;
  status: OutputStatus;
  parent_output_id?: string;
  relations_generated?: string[];
  metadata?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

// ────────────────────────────────────────────────────────────────
// Agent
// ────────────────────────────────────────────────────────────────

export interface AgentProfile {
  id: string;
  name: string;
  role: AgentRole;
  description: string;
  capabilities: string[];
  input_types: ObjectType[];
  output_types: OutputType[];
  default_actions: string[];
  system_prompt: string;
  output_schema_id: string;
  model: string;
  temperature?: number;
  max_context_tokens?: number;
  metadata?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

// ────────────────────────────────────────────────────────────────
// AgentRun
// ────────────────────────────────────────────────────────────────

export interface UsedContextRef {
  kind: "object" | "region" | "annotation" | "relation" | "constraint";
  id: string;
  label: string;
}

export interface AgentUnderstanding {
  task: string;
  goal: string;
  constraints: string[];
  used_context: UsedContextRef[];
  expected_output: string[];
  model_generated_at: string;
}

export interface AgentContextSummary {
  object_count: number;
  region_count: number;
  annotation_count: number;
  relation_count: number;
  persistent_constraints: string[];
  token_estimate: number;
}

export interface RunProgressEntry {
  step: RunProgressStep | string;
  status: RunProgressStatus;
  started_at: string;
  finished_at?: string;
  note?: string;
}

/** A single step in a multi-agent run (Planner / Generator / Reviewer). */
export interface RunStep {
  id: string;
  role: "planner" | "generator" | "reviewer";
  status: "pending" | "running" | "done" | "failed";
  started_at: string;
  finished_at?: string;
  /** Structured input for this step (plan for generator, output for reviewer). */
  input?: Record<string, unknown>;
  /** Structured output of this step (plan from planner, artifact from generator, review from reviewer). */
  output?: Record<string, unknown>;
  note?: string;
  /** For iterations: which step this is a redo of. */
  parent_step_id?: string;
  iteration?: number;
}

/** The execution plan produced by Planner. */
export interface ExecutionPlan {
  goal: string;
  mode: "text" | "diagram" | "image";
  steps: Array<{
    action: string;
    target: string;
    detail?: string;
  }>;
  notes?: string;
}

/** A reviewer's verdict on a generated artifact. */
export interface ReviewVerdict {
  passed: boolean;
  score: number; // 0-10
  issues: Array<{ severity: "warning" | "error"; message: string }>;
  suggestions: string[];
  summary: string;
}

export interface AgentRun {
  id: string;
  canvas_id: string;
  agent_id: string;
  selection_id: string;
  annotation_id?: string;
  understanding?: AgentUnderstanding;
  context_summary?: AgentContextSummary;
  status: AgentRunStatus;
  progress: RunProgressEntry[];
  steps: RunStep[];
  plan?: ExecutionPlan;
  error?: string;
  started_at?: string;
  finished_at?: string;
  output_id?: string;
  created_at: string;
  updated_at: string;
}

// ────────────────────────────────────────────────────────────────
// Canvas (top-level)
// ────────────────────────────────────────────────────────────────

export interface CanvasMetadata {
  description?: string;
  tags?: string[];
  cover_color?: string;
  [key: string]: unknown;
}

export interface CanvasDSL {
  id: string;
  title: string;
  owner_id: string;
  version: number;
  metadata: CanvasMetadata;
  objects: CanvasObject[];
  regions: Region[];
  relations: Relation[];
  annotations: Annotation[];
  selections: SelectionSnapshot[];
  outputs: Output[];
  agent_runs: AgentRun[];
  created_at: string;
  updated_at: string;
}

// Re-export constants types for convenience
export type {
  AgentRole,
  AgentRunStatus,
  AnnotationAnchorType,
  AnnotationIntentType,
  AnnotationStatus,
  AnnotationTargetScope,
  ObjectType,
  OutputInsertStrategy,
  OutputStatus,
  OutputType,
  RegionStatus,
  RelationType,
  RunProgressStatus,
  RunProgressStep,
  ShapeType,
};
