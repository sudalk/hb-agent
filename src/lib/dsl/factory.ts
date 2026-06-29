// Entity factories: canonical ways to construct DSL entities with sane defaults
// and consistent timestamps. Always prefer these over `Object.assign` ad-hoc.

import { nowIso } from "@/lib/utils/cn";
import { DEFAULT_USER_ID } from "./constants";
import {
  genAnnotationId,
  genAgentId,
  genCanvasId,
  genObjectId,
  genOutputId,
  genRegionId,
  genRelationId,
  genSelectionId,
} from "./ids";
import type {
  AgentProfile,
  Annotation,
  AnnotationIntentType,
  AnnotationTarget,
  CanvasDSL,
  CanvasObject,
  ObjectContent,
  ObjectType,
  Output,
  OutputContent,
  OutputSource,
  OutputType,
  Position,
  Region,
  RegionMetadata,
  Relation,
  RelationType,
  SelectionSnapshot,
  SelectionSnapshotData,
} from "./types";

// ────────────────────────────────────────────────────────────────
// Canvas
// ────────────────────────────────────────────────────────────────

export function createCanvas(input: {
  title: string;
  ownerId?: string;
  metadata?: Record<string, unknown>;
}): CanvasDSL {
  const now = nowIso();
  return {
    id: genCanvasId(),
    title: input.title,
    owner_id: input.ownerId ?? DEFAULT_USER_ID,
    version: 1,
    metadata: {
      ...(input.metadata ?? {}),
    },
    objects: [],
    regions: [],
    relations: [],
    annotations: [],
    selections: [],
    outputs: [],
    agent_runs: [],
    created_at: now,
    updated_at: now,
  };
}

// ────────────────────────────────────────────────────────────────
// Object
// ────────────────────────────────────────────────────────────────

export function createObject(input: {
  canvasId: string;
  type: ObjectType;
  title: string;
  content: ObjectContent;
  position: Position;
  style?: CanvasObject["style"];
  metadata?: Partial<CanvasObject["metadata"]>;
  id?: string;
}): CanvasObject {
  const now = nowIso();
  return {
    id: input.id ?? genObjectId(),
    canvas_id: input.canvasId,
    type: input.type,
    title: input.title,
    content: input.content,
    position: input.position,
    style: input.style,
    metadata: {
      created_by: DEFAULT_USER_ID,
      ...(input.metadata ?? {}),
    },
    created_at: now,
    updated_at: now,
  };
}

// Convenience helpers for the most common object kinds.
export function createTextObject(input: {
  canvasId: string;
  title: string;
  text: string;
  position: Position;
  format?: "plain" | "markdown";
}): CanvasObject {
  return createObject({
    canvasId: input.canvasId,
    type: "text",
    title: input.title,
    position: input.position,
    content: { kind: "text", text: input.text, format: input.format ?? "markdown" },
  });
}

export function createImageObject(input: {
  canvasId: string;
  title: string;
  url: string;
  width: number;
  height: number;
  position: Position;
}): CanvasObject {
  return createObject({
    canvasId: input.canvasId,
    type: "image",
    title: input.title,
    position: input.position,
    content: { kind: "image", url: input.url, width: input.width, height: input.height },
  });
}

export function createCodeObject(input: {
  canvasId: string;
  title: string;
  code: string;
  language: string;
  position: Position;
}): CanvasObject {
  return createObject({
    canvasId: input.canvasId,
    type: "code",
    title: input.title,
    position: input.position,
    content: { kind: "code", code: input.code, language: input.language },
  });
}

export function createDiagramNodeObject(input: {
  canvasId: string;
  title: string;
  nodeType: string;
  position: Position;
  props?: Record<string, unknown>;
}): CanvasObject {
  return createObject({
    canvasId: input.canvasId,
    type: "diagram_node",
    title: input.title,
    position: input.position,
    content: { kind: "diagram_node", node_type: input.nodeType, props: input.props ?? {} },
  });
}

// ────────────────────────────────────────────────────────────────
// Region
// ────────────────────────────────────────────────────────────────

export function createRegion(input: {
  canvasId: string;
  title: string;
  position: Position;
  memberObjectIds?: string[];
  memberRegionIds?: string[];
  style?: Region["style"];
  metadata?: Partial<RegionMetadata>;
  id?: string;
}): Region {
  const now = nowIso();
  return {
    id: input.id ?? genRegionId(),
    canvas_id: input.canvasId,
    title: input.title,
    member_object_ids: input.memberObjectIds ?? [],
    member_region_ids: input.memberRegionIds ?? [],
    position: input.position,
    style: input.style,
    metadata: {
      status: "draft",
      ...(input.metadata ?? {}),
    },
    created_at: now,
    updated_at: now,
  };
}

// ────────────────────────────────────────────────────────────────
// Relation
// ────────────────────────────────────────────────────────────────

export function createRelation(input: {
  canvasId: string;
  fromObjectId: string;
  toObjectId: string;
  type: RelationType;
  label?: string;
  id?: string;
}): Relation {
  return {
    id: input.id ?? genRelationId(),
    canvas_id: input.canvasId,
    from_object_id: input.fromObjectId,
    to_object_id: input.toObjectId,
    type: input.type,
    label: input.label,
    metadata: {},
    created_at: nowIso(),
  };
}

// ────────────────────────────────────────────────────────────────
// Annotation
// ────────────────────────────────────────────────────────────────

export function createAnnotation(input: {
  canvasId: string;
  target: AnnotationTarget;
  intentType: AnnotationIntentType;
  text: string;
  persistent?: boolean;
  createdBy?: string;
  detectedBy?: "user" | "auto";
  confidence?: number;
  id?: string;
}): Annotation {
  const now = nowIso();
  return {
    id: input.id ?? genAnnotationId(),
    canvas_id: input.canvasId,
    target: input.target,
    intent: {
      type: input.intentType,
      text: input.text,
      detected_by: input.detectedBy ?? "user",
      confidence: input.confidence,
    },
    status: "pending",
    persistent: input.persistent ?? false,
    created_by: input.createdBy ?? DEFAULT_USER_ID,
    metadata: {},
    created_at: now,
    updated_at: now,
  };
}

// ────────────────────────────────────────────────────────────────
// Selection snapshot
// ────────────────────────────────────────────────────────────────

export function createSelectionSnapshot(input: {
  canvasId: string;
  objectIds: string[];
  regionIds?: string[];
  annotationIds?: string[];
  imageRegions?: SelectionSnapshot["image_regions"];
  snapshot: SelectionSnapshotData;
  id?: string;
}): SelectionSnapshot {
  return {
    id: input.id ?? genSelectionId(),
    canvas_id: input.canvasId,
    object_ids: input.objectIds,
    region_ids: input.regionIds ?? [],
    annotation_ids: input.annotationIds ?? [],
    image_regions: input.imageRegions ?? [],
    snapshot: input.snapshot,
    created_at: nowIso(),
  };
}

// ────────────────────────────────────────────────────────────────
// Output
// ────────────────────────────────────────────────────────────────

export function createOutput(input: {
  canvasId: string;
  agentRunId: string;
  source: OutputSource;
  type: OutputType;
  title: string;
  content: OutputContent;
  parentOutputId?: string;
  id?: string;
}): Output {
  const now = nowIso();
  return {
    id: input.id ?? genOutputId(),
    canvas_id: input.canvasId,
    agent_run_id: input.agentRunId,
    source: input.source,
    type: input.type,
    title: input.title,
    content: input.content,
    status: "draft",
    parent_output_id: input.parentOutputId,
    relations_generated: [],
    metadata: {},
    created_at: now,
    updated_at: now,
  };
}

// ────────────────────────────────────────────────────────────────
// Agent profile
// ────────────────────────────────────────────────────────────────

export function createAgentProfile(input: {
  name: string;
  role: AgentProfile["role"];
  description: string;
  capabilities: string[];
  inputTypes: ObjectType[];
  outputTypes: OutputType[];
  defaultActions: string[];
  systemPrompt: string;
  outputSchemaId: string;
  model?: string;
  temperature?: number;
  maxContextTokens?: number;
  id?: string;
}): AgentProfile {
  const now = nowIso();
  return {
    id: input.id ?? genAgentId(),
    name: input.name,
    role: input.role,
    description: input.description,
    capabilities: input.capabilities,
    input_types: input.inputTypes,
    output_types: input.outputTypes,
    default_actions: input.defaultActions,
    system_prompt: input.systemPrompt,
    output_schema_id: input.outputSchemaId,
    model: input.model ?? "gpt-4o-mini",
    temperature: input.temperature ?? 0.7,
    max_context_tokens: input.maxContextTokens ?? 8000,
    metadata: {},
    created_at: now,
    updated_at: now,
  };
}
