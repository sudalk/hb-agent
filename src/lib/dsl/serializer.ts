// DSL <-> Prisma row conversion helpers.
//
// Because SQLite doesn't support Prisma's native Json type, all structured
// fields are stored as JSON-encoded strings. These helpers centralize the
// parse/stringify logic so repositories don't have to repeat it.

import {
  agentContextSummarySchema,
  agentProfileSchema,
  agentRunSchema,
  agentUnderstandingSchema,
  annotationSchema,
  canvasMetadataSchema,
  canvasObjectSchema,
  outputContentSchema,
  outputSourceSchema,
  regionMetadataSchema,
  regionSchema,
  relationSchema,
  runProgressEntrySchema,
  selectionSnapshotDataSchema,
  selectionSnapshotSchema,
} from "./schemas";
import type {
  AgentContextSummary,
  AgentProfile,
  AgentRun,
  AgentUnderstanding,
  Annotation,
  CanvasMetadata,
  CanvasObject,
  Output,
  OutputContent,
  OutputSource,
  Region,
  RegionMetadata,
  Relation,
  RunProgressEntry,
  SelectionSnapshot,
  SelectionSnapshotData,
} from "./types";

/** Parse a JSON string field with a Zod schema. Returns fallback on parse failure. */
function parseField<T>(
  raw: string | null | undefined,
  schema: { parse: (v: unknown) => T } | null,
  fallback: T,
): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (schema === null) return parsed as T;
    return schema.parse(parsed);
  } catch {
    return fallback;
  }
}

/** Stringify a value for DB storage. */
function stringify(value: unknown): string {
  return JSON.stringify(value);
}

// ────────────────────────────────────────────────────────────────
// Object
// ────────────────────────────────────────────────────────────────

export function parseObject(row: {
  id: string;
  canvasId: string;
  type: string;
  title: string;
  content: string;
  position: string;
  style: string | null;
  metadata: string;
  createdAt: Date;
  updatedAt: Date;
}): CanvasObject {
  const obj = {
    id: row.id,
    canvas_id: row.canvasId,
    type: row.type,
    title: row.title,
    content: JSON.parse(row.content),
    position: JSON.parse(row.position),
    style: row.style ? JSON.parse(row.style) : undefined,
    metadata: parseField(row.metadata, null, { created_by: "user_local" } as CanvasObject["metadata"]),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
  return canvasObjectSchema.parse(obj) as CanvasObject;
}

export function serializeObject(obj: CanvasObject) {
  return {
    id: obj.id,
    canvasId: obj.canvas_id,
    type: obj.type,
    title: obj.title,
    content: stringify(obj.content),
    position: stringify(obj.position),
    style: obj.style ? stringify(obj.style) : null,
    metadata: stringify(obj.metadata),
  };
}

// ────────────────────────────────────────────────────────────────
// Region
// ────────────────────────────────────────────────────────────────

export function parseRegion(row: {
  id: string;
  canvasId: string;
  title: string;
  memberObjectIds: string;
  memberRegionIds: string;
  position: string;
  style: string | null;
  metadata: string;
  createdAt: Date;
  updatedAt: Date;
}): Region {
  const region = {
    id: row.id,
    canvas_id: row.canvasId,
    title: row.title,
    member_object_ids: JSON.parse(row.memberObjectIds) as string[],
    member_region_ids: JSON.parse(row.memberRegionIds) as string[],
    position: JSON.parse(row.position),
    style: row.style ? JSON.parse(row.style) : undefined,
    metadata: parseField(row.metadata, null, { status: "draft" } as RegionMetadata),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
  return regionSchema.parse(region) as Region;
}

export function serializeRegion(region: Region) {
  return {
    id: region.id,
    canvasId: region.canvas_id,
    title: region.title,
    memberObjectIds: stringify(region.member_object_ids),
    memberRegionIds: stringify(region.member_region_ids),
    position: stringify(region.position),
    style: region.style ? stringify(region.style) : null,
    metadata: stringify(region.metadata),
  };
}

// ────────────────────────────────────────────────────────────────
// Relation
// ────────────────────────────────────────────────────────────────

export function parseRelation(row: {
  id: string;
  canvasId: string;
  fromObjectId: string;
  toObjectId: string;
  type: string;
  label: string | null;
  metadata: string;
  createdAt: Date;
}): Relation {
  return relationSchema.parse({
    id: row.id,
    canvas_id: row.canvasId,
    from_object_id: row.fromObjectId,
    to_object_id: row.toObjectId,
    type: row.type,
    label: row.label ?? undefined,
    metadata: row.metadata ? JSON.parse(row.metadata) : undefined,
    created_at: row.createdAt.toISOString(),
  }) as Relation;
}

export function serializeRelation(rel: Relation) {
  return {
    id: rel.id,
    canvasId: rel.canvas_id,
    fromObjectId: rel.from_object_id,
    toObjectId: rel.to_object_id,
    type: rel.type,
    label: rel.label ?? null,
    metadata: stringify(rel.metadata ?? {}),
  };
}

// ────────────────────────────────────────────────────────────────
// Annotation
// ────────────────────────────────────────────────────────────────

export function parseAnnotation(row: {
  id: string;
  canvasId: string;
  target: string;
  intent: string;
  status: string;
  persistent: boolean;
  createdBy: string;
  resolvedByAgentRunId: string | null;
  metadata: string;
  createdAt: Date;
  updatedAt: Date;
}): Annotation {
  return annotationSchema.parse({
    id: row.id,
    canvas_id: row.canvasId,
    target: JSON.parse(row.target),
    intent: JSON.parse(row.intent),
    status: row.status,
    persistent: row.persistent,
    created_by: row.createdBy,
    resolved_by_agent_run_id: row.resolvedByAgentRunId ?? undefined,
    metadata: row.metadata ? JSON.parse(row.metadata) : undefined,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  }) as Annotation;
}

export function serializeAnnotation(ann: Annotation) {
  return {
    id: ann.id,
    canvasId: ann.canvas_id,
    target: stringify(ann.target),
    intent: stringify(ann.intent),
    status: ann.status,
    persistent: ann.persistent,
    createdBy: ann.created_by,
    resolvedByAgentRunId: ann.resolved_by_agent_run_id ?? null,
    metadata: stringify(ann.metadata ?? {}),
  };
}

// ────────────────────────────────────────────────────────────────
// SelectionSnapshot
// ────────────────────────────────────────────────────────────────

export function parseSelectionSnapshot(row: {
  id: string;
  canvasId: string;
  objectIds: string;
  regionIds: string;
  annotationIds: string;
  imageRegions: string;
  snapshot: string;
  createdAt: Date;
}): SelectionSnapshot {
  return selectionSnapshotSchema.parse({
    id: row.id,
    canvas_id: row.canvasId,
    object_ids: JSON.parse(row.objectIds),
    region_ids: JSON.parse(row.regionIds),
    annotation_ids: JSON.parse(row.annotationIds),
    image_regions: JSON.parse(row.imageRegions),
    snapshot: parseField(row.snapshot, selectionSnapshotDataSchema, {
      objects: [],
      regions: [],
      relations: [],
      annotations: [],
    }),
    created_at: row.createdAt.toISOString(),
  }) as SelectionSnapshot;
}

export function serializeSelectionSnapshot(sel: SelectionSnapshot) {
  return {
    id: sel.id,
    canvasId: sel.canvas_id,
    objectIds: stringify(sel.object_ids),
    regionIds: stringify(sel.region_ids),
    annotationIds: stringify(sel.annotation_ids),
    imageRegions: stringify(sel.image_regions),
    snapshot: stringify(sel.snapshot),
  };
}

// ────────────────────────────────────────────────────────────────
// AgentProfile
// ────────────────────────────────────────────────────────────────

export function parseAgentProfile(row: {
  id: string;
  name: string;
  role: string;
  description: string;
  capabilities: string;
  inputTypes: string;
  outputTypes: string;
  defaultActions: string;
  systemPrompt: string;
  outputSchemaId: string;
  model: string;
  temperature: number;
  metadata: string;
  createdAt: Date;
  updatedAt: Date;
}): AgentProfile {
  return agentProfileSchema.parse({
    id: row.id,
    name: row.name,
    role: row.role,
    description: row.description,
    capabilities: JSON.parse(row.capabilities),
    input_types: JSON.parse(row.inputTypes),
    output_types: JSON.parse(row.outputTypes),
    default_actions: JSON.parse(row.defaultActions),
    system_prompt: row.systemPrompt,
    output_schema_id: row.outputSchemaId,
    model: row.model,
    temperature: row.temperature,
    metadata: row.metadata ? JSON.parse(row.metadata) : undefined,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  }) as AgentProfile;
}

export function serializeAgentProfile(agent: AgentProfile) {
  return {
    id: agent.id,
    name: agent.name,
    role: agent.role,
    description: agent.description,
    capabilities: stringify(agent.capabilities),
    inputTypes: stringify(agent.input_types),
    outputTypes: stringify(agent.output_types),
    defaultActions: stringify(agent.default_actions),
    systemPrompt: agent.system_prompt,
    outputSchemaId: agent.output_schema_id,
    model: agent.model,
    temperature: agent.temperature ?? 0.7,
    metadata: stringify(agent.metadata ?? {}),
  };
}

// ────────────────────────────────────────────────────────────────
// AgentRun
// ────────────────────────────────────────────────────────────────

export function parseAgentRun(row: {
  id: string;
  canvasId: string;
  agentId: string | null;
  selectionId: string;
  annotationId: string | null;
  understanding: string | null;
  contextSummary: string | null;
  status: string;
  progress: string;
  steps: string | null;
  plan: string | null;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  output?: { id: string } | null;
}): AgentRun {
  return agentRunSchema.parse({
    id: row.id,
    canvas_id: row.canvasId,
    agent_id: row.agentId ?? "",
    selection_id: row.selectionId,
    annotation_id: row.annotationId ?? undefined,
    understanding: parseField(row.understanding, agentUnderstandingSchema, undefined),
    context_summary: parseField(row.contextSummary, agentContextSummarySchema, undefined),
    status: row.status,
    progress: parseField(row.progress, { parse: (v: unknown) => runProgressEntrySchema.array().parse(v) }, []),
    steps: parseField(row.steps, { parse: (v: unknown) => (Array.isArray(v) ? v : []) }, []),
    plan: parseField(row.plan, { parse: (v: unknown) => v as never }, undefined),
    error: row.error ?? undefined,
    started_at: row.startedAt?.toISOString(),
    finished_at: row.finishedAt?.toISOString(),
    output_id: row.output?.id ?? undefined,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  }) as AgentRun;
}

export function serializeAgentRunFields(
  run: Partial<Omit<AgentRun, "error">> & Pick<AgentRun, "id"> & { error?: string | null },
) {
  return {
    understanding: run.understanding ? stringify(run.understanding) : undefined,
    contextSummary: run.context_summary ? stringify(run.context_summary) : undefined,
    progress: run.progress ? stringify(run.progress) : undefined,
    steps: run.steps ? stringify(run.steps) : undefined,
    plan: run.plan ? stringify(run.plan) : undefined,
    status: run.status,
    error: run.error === null ? null : run.error,
    startedAt: run.started_at ? new Date(run.started_at) : undefined,
    finishedAt: run.finished_at ? new Date(run.finished_at) : undefined,
    annotationId: run.annotation_id,
  };
}

// ────────────────────────────────────────────────────────────────
// Output
// ────────────────────────────────────────────────────────────────

export function parseOutput(row: {
  id: string;
  canvasId: string;
  agentRunId: string;
  source: string;
  type: string;
  title: string;
  content: string;
  status: string;
  parentOutputId: string | null;
  relationsGenerated: string;
  metadata: string;
  createdAt: Date;
  updatedAt: Date;
}): Output {
  const parsed = {
    id: row.id,
    canvas_id: row.canvasId,
    agent_run_id: row.agentRunId,
    source: parseField(row.source, outputSourceSchema, {
      selection_id: "",
      agent_id: "",
      context_ref_ids: [],
    } as OutputSource),
    type: row.type,
    title: row.title,
    content: parseField(row.content, outputContentSchema, {
      summary: "",
      body: {},
      markdown: "",
    } as OutputContent),
    status: row.status,
    parent_output_id: row.parentOutputId ?? undefined,
    relations_generated: JSON.parse(row.relationsGenerated),
    metadata: row.metadata ? JSON.parse(row.metadata) : undefined,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
  return parsed as Output;
}

export function serializeOutput(out: Output) {
  return {
    id: out.id,
    canvasId: out.canvas_id,
    agentRunId: out.agent_run_id,
    source: stringify(out.source),
    type: out.type,
    title: out.title,
    content: stringify(out.content),
    status: out.status,
    parentOutputId: out.parent_output_id ?? null,
    relationsGenerated: stringify(out.relations_generated ?? []),
    metadata: stringify(out.metadata ?? {}),
  };
}

// ────────────────────────────────────────────────────────────────
// Canvas metadata
// ────────────────────────────────────────────────────────────────

export function parseCanvasMetadata(raw: string): CanvasMetadata {
  return parseField(raw, canvasMetadataSchema, {});
}

export function serializeCanvasMetadata(meta: CanvasMetadata): string {
  return stringify(meta);
}

// Export helper types for repositories
export type {
  AgentContextSummary,
  AgentUnderstanding,
  RunProgressEntry,
  SelectionSnapshotData,
  RegionMetadata,
};
