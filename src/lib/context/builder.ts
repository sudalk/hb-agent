// Agent Context Builder.
//
// Converts a Selection + Annotation + AgentProfile into a structured context
// object that the Agent runtime can pass to the LLM.
//
// Assembly rules (from PRD §7.8):
//   1. Selection first — user-selected content is always the core.
//   2. Region supplement — if selection belongs to a region, pull other members.
//   3. Relation expansion — one-hop relations around selected objects.
//   4. Persistent annotation injection — canvas-wide constraints always included.
//   5. Agent profile filter — different agents read different context slices.

import { findRegionsContainingAny } from "@/lib/db/repositories/regionRepo";
import { findRelationsTouchingObjects } from "@/lib/db/repositories/relationRepo";
import {
  findActiveByTargets,
  findPersistentByCanvas,
} from "@/lib/db/repositories/annotationRepo";
import { getSelectionSnapshotById } from "@/lib/db/repositories/selectionRepo";
import type {
  AgentProfile,
  Annotation,
  CanvasObject,
  Relation,
  SelectionSnapshot,
} from "@/lib/dsl/types";
import type { CoreMessage } from "ai";
import { getOutputSchema } from "@/lib/agents/schemas";
import type { OutputSchemaDef } from "@/lib/agents/schemas";

// ────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────

export interface BuiltContext {
  agent_id: string;
  task: {
    action: string;
    instruction: string;
  };
  selection: {
    objects: CanvasObject[];
    regions: SelectionSnapshot["snapshot"]["regions"];
    image_regions: SelectionSnapshot["image_regions"];
  };
  active_annotations: Annotation[];
  persistent_constraints: Annotation[];
  relations: Relation[];
  output_schema: OutputSchemaDef;
  token_estimate: number;
}

export interface BuildContextInput {
  canvasId: string;
  selectionId: string;
  annotationId?: string;
  agentId: string;
  agent: AgentProfile;
}

// ────────────────────────────────────────────────────────────────
// Main builder
// ────────────────────────────────────────────────────────────────

export async function buildAgentContext(input: BuildContextInput): Promise<BuiltContext> {
  const { agent, canvasId, annotationId } = input;

  // 1. Load the selection snapshot (frozen, anti-drift)
  const selection = await getSelectionSnapshotById(input.selectionId);
  if (!selection) {
    throw new Error(`Selection not found: ${input.selectionId}`);
  }

  // Selection objects come from the snapshot directly (never the live DB)
  const selectedObjectIds = new Set(selection.object_ids);
  const selectedObjects = selection.snapshot.objects.filter((o) =>
    selectedObjectIds.has(o.id),
  );

  // 2. Region supplement: regions in the snapshot that contain selected objects
  const selectedRegionIds = new Set(selection.region_ids);
  const selectedRegions = selection.snapshot.regions.filter((r) =>
    selectedRegionIds.has(r.id),
  );
  // Also pull regions that contain selected objects (from snapshot, since DB
  // may have changed since snapshot was taken)
  const regionsContainingSelected = selection.snapshot.regions.filter(
    (r) => !selectedRegionIds.has(r.id) && r.member_object_ids.some((oid) => selectedObjectIds.has(oid)),
  );
  const allRelevantRegions = [...selectedRegions, ...regionsContainingSelected];

  // 3. Relation expansion: one-hop relations from the snapshot
  const allObjectIds = new Set<string>(selectedObjectIds);
  for (const r of regionsContainingSelected) {
    for (const oid of r.member_object_ids) allObjectIds.add(oid);
  }
  const relations = selection.snapshot.relations.filter(
    (r) => allObjectIds.has(r.from_object_id) || allObjectIds.has(r.to_object_id),
  );

  // 4. Persistent constraints (canvas-wide, always injected)
  //    These come from the LIVE DB, not the snapshot — the user may have added
  //    a new persistent constraint after the snapshot was taken. This is the
  //    one exception to "snapshot is the source of truth" because constraints
  //    are project-level, not selection-level.
  const persistentConstraints = await findPersistentByCanvas(canvasId);

  // 5. Active annotations: from snapshot + live DB
  //    Snapshot annotations are frozen. We also query the live DB for any
  //    new active annotations targeting the selected objects.
  const snapshotAnnotations = selection.snapshot.annotations;
  const liveActiveAnnotations = await findActiveByTargets(
    canvasId,
    [...allObjectIds],
    [...selectedRegionIds],
  );
  // Merge, dedupe by id, prefer snapshot version (frozen)
  const seenIds = new Set(snapshotAnnotations.map((a) => a.id));
  const mergedAnnotations = [
    ...snapshotAnnotations,
    ...liveActiveAnnotations.filter((a) => !seenIds.has(a.id)),
  ];

  // 6. Agent profile filter — different agents care about different slices.
  //    MVP: all agents get the same context, but the filter is a hook for
  //    future customization (e.g. Review Agent also reads historical outputs).
  const filtered = filterContextForAgent({
    agent,
    selectedObjects,
    selectedRegions: allRelevantRegions,
    activeAnnotations: mergedAnnotations,
    persistentConstraints,
    relations,
  });

  // 7. Resolve the triggering annotation (for the task instruction)
  const triggerAnnotation = annotationId
    ? mergedAnnotations.find((a) => a.id === annotationId)
    : undefined;

  // 8. Infer the task action from agent.default_actions + annotation intent
  const action = inferAction(agent, triggerAnnotation);

  // 9. Load output schema
  const outputSchema = getOutputSchema(agent.output_schema_id);

  // 10. Token estimate (rough — 4 chars per token)
  const tokenEstimate = estimateTokens(filtered);

  return {
    agent_id: agent.id,
    task: {
      action,
      instruction: triggerAnnotation?.intent.text ?? "",
    },
    selection: {
      objects: filtered.objects,
      regions: filtered.regions,
      image_regions: selection.image_regions,
    },
    active_annotations: filtered.activeAnnotations,
    persistent_constraints: filtered.persistentConstraints,
    relations: filtered.relations,
    output_schema: outputSchema,
    token_estimate: tokenEstimate,
  };
}

// ────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────

interface FilterInput {
  agent: AgentProfile;
  selectedObjects: CanvasObject[];
  selectedRegions: SelectionSnapshot["snapshot"]["regions"];
  activeAnnotations: Annotation[];
  persistentConstraints: Annotation[];
  relations: Relation[];
}

interface FilterOutput {
  objects: CanvasObject[];
  regions: SelectionSnapshot["snapshot"]["regions"];
  activeAnnotations: Annotation[];
  persistentConstraints: Annotation[];
  relations: Relation[];
}

function filterContextForAgent(input: FilterInput): FilterOutput {
  // MVP: no per-agent filtering yet. The hook is here for future use.
  // Example future logic:
  //   - Review Agent: also include outputs of prior runs on the same objects
  //   - Architecture Agent: only include diagram_node / code / text objects
  //     (filter out pure comments)
  return {
    objects: input.selectedObjects,
    regions: input.selectedRegions,
    activeAnnotations: input.activeAnnotations,
    persistentConstraints: input.persistentConstraints,
    relations: input.relations,
  };
}

function inferAction(agent: AgentProfile, annotation?: Annotation): string {
  if (annotation) {
    // Map intent type to a default action
    const intentActionMap: Record<string, string> = {
      task: agent.default_actions[0] ?? "execute",
      goal: agent.default_actions[0] ?? "execute",
      constraint: "check_compliance",
      idea: agent.default_actions[0] ?? "execute",
      question: "answer",
      comment: "respond",
    };
    return intentActionMap[annotation.intent.type] ?? agent.default_actions[0] ?? "execute";
  }
  return agent.default_actions[0] ?? "execute";
}

function estimateTokens(ctx: FilterOutput): number {
  // Rough: 4 chars ≈ 1 token. Serialize everything to a string and measure.
  const text = JSON.stringify({
    objects: ctx.objects.map((o) => ({ title: o.title, content: o.content })),
    regions: ctx.regions.map((r) => ({ title: r.title, members: r.member_object_ids })),
    annotations: [...ctx.activeAnnotations, ...ctx.persistentConstraints].map((a) => ({
      type: a.intent.type,
      text: a.intent.text,
    })),
    relations: ctx.relations.map((r) => ({ type: r.type, label: r.label })),
  });
  return Math.ceil(text.length / 4);
}

// ────────────────────────────────────────────────────────────────
// Context → LLM message conversion
// ────────────────────────────────────────────────────────────────

export interface ContextMessages {
  system: string;
  messages: CoreMessage[];
}

/**
 * Convert a BuiltContext into LLM messages.
 *
 * Vision support: when the selection contains image objects, they are added
 * as multimodal image content parts so gpt-5.5 (vision-capable) can "see"
 * them. This enables the PRD §6.7 image local annotation use case — the LLM
 * reads the image + bbox + annotation text and produces structured advice.
 */
export async function contextToMessages(ctx: BuiltContext): Promise<ContextMessages> {
  // We build the user message as a multimodal content array. When there are
  // no images, we still use the array form (with a single text part) for
  // consistency — the AI SDK handles both.
  const contentParts: Array<
    | { type: "text"; text: string }
    | { type: "image"; image: URL }
  > = [];

  const sections: string[] = [];

  // Task
  sections.push(`## 任务\n动作: ${ctx.task.action}\n指令: ${ctx.task.instruction || "(未指定)"}`);

  // Selection
  if (ctx.selection.objects.length > 0) {
    const objList = ctx.selection.objects.map((o, i) => {
      const content = summarizeObjectContent(o);
      return `${i + 1}. [${o.id}] ${o.title} (${o.type})\n${content}`;
    });
    sections.push(`## 选中对象\n${objList.join("\n")}`);
  }

  // Regions
  if (ctx.selection.regions.length > 0) {
    const regionList = ctx.selection.regions.map((r) => {
      const members = r.member_object_ids.join(", ") || "(空)";
      return `- [${r.id}] ${r.title} (成员: ${members})`;
    });
    sections.push(`## 所属区域\n${regionList.join("\n")}`);
  }

  // Image regions (PRD §6.7) — include bbox + instruction, and attach the
  // actual image as a vision content part so the LLM can see it.
  if (ctx.selection.image_regions.length > 0) {
    const imgList = ctx.selection.image_regions.map((ir) => {
      const b = ir.bbox;
      return `- 图片 ${ir.object_id} 局部 (bbox: x=${b.x}, y=${b.y}, w=${b.width}, h=${b.height})`;
    });
    sections.push(`## 图片局部选区\n${imgList.join("\n")}`);

    // Attach each image as a vision part. For local images (relative URLs),
    // read from disk and convert to base64 data URL — the relay API can't
    // fetch http://localhost URLs, so we inline the image bytes.
    for (const ir of ctx.selection.image_regions) {
      const imgObj = ctx.selection.objects.find((o) => o.id === ir.object_id);
      if (imgObj && imgObj.content.kind === "image") {
        const url = imgObj.content.url;
        let imageUrl: URL | null = null;
        if (url.startsWith("http://") || url.startsWith("https://")) {
          imageUrl = new URL(url);
        } else if (url.startsWith("/")) {
          // Local file — read as base64 data URL
          const { localImageToDataUrl } = require("@/lib/llm/client") as {
            localImageToDataUrl: (u: string) => Promise<string | null>;
          };
          const dataUrl = await localImageToDataUrl(url);
          if (dataUrl) {
            imageUrl = new URL(dataUrl);
          }
        }
        if (imageUrl) {
          contentParts.push({ type: "image", image: imageUrl });
        }
      }
    }
  }

  // Active annotations
  if (ctx.active_annotations.length > 0) {
    const annList = ctx.active_annotations.map((a) => {
      return `- [${a.intent.type}] ${a.intent.text}${a.persistent ? " (持久)" : ""}`;
    });
    sections.push(`## 相关批注\n${annList.join("\n")}`);
  }

  // Persistent constraints (always included)
  if (ctx.persistent_constraints.length > 0) {
    const constraintList = ctx.persistent_constraints.map((a) => {
      return `- ${a.intent.text}`;
    });
    sections.push(`## 持久约束 (必须遵守)\n${constraintList.join("\n")}`);
  }

  // Relations
  if (ctx.relations.length > 0) {
    const relList = ctx.relations.map((r) => {
      return `- ${r.from_object_id} --${r.type}${r.label ? ` (${r.label})` : ""}--> ${r.to_object_id}`;
    });
    sections.push(`## 关系\n${relList.join("\n")}`);
  }

  sections.push(`## 输出要求\n严格按 schema 输出，schema id: ${ctx.output_schema.id}`);

  // Add the text section as the first content part
  contentParts.unshift({ type: "text", text: sections.join("\n\n") });

  return {
    system: "", // System prompt comes from the agent profile
    messages: [{ role: "user", content: contentParts }],
  };
}

function summarizeObjectContent(obj: CanvasObject): string {
  switch (obj.content.kind) {
    case "text":
      return obj.content.text.slice(0, 500) + (obj.content.text.length > 500 ? "..." : "");
    case "rich_text": {
      const text = obj.content.plain_text || obj.content.markdown;
      return `[文档] ${text.slice(0, 1200)}${text.length > 1200 ? "..." : ""}`;
    }
    case "code":
      return `\`\`\`${obj.content.language}\n${obj.content.code.slice(0, 500)}\n\`\`\``;
    case "image":
      return `[图片 ${obj.content.width}x${obj.content.height}] ${obj.content.url}`;
    case "diagram_node":
      return `[节点 ${obj.content.node_type}] ${JSON.stringify(obj.content.props).slice(0, 200)}`;
    case "file":
      return `[文件 ${obj.content.filename}] ${obj.content.mime} ${obj.content.size} bytes`;
    case "output":
      return `[Output ${obj.content.output_id}] ${obj.content.rendered_summary}`;
    case "shape":
      return `[形状 ${obj.content.shape_type}]`;
    case "diagram":
      return `[图表 ${obj.content.diagram_type ?? ""}] ${obj.content.summary ?? ""}\n\`\`\`\n${obj.content.mermaid_code}\n\`\`\``;
  }
}
