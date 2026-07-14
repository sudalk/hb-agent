// Shared output insertion logic — used by both the canvas outputs route and
// the standalone /outputs/:outputId/insert route.
//
// Lives outside route files because Next.js forbids exporting non-HTTP-method
// functions from route.ts files.

import { z } from "zod";
import { getCanvasById } from "@/lib/db/repositories/canvasRepo";
import { getOutputById, updateOutput } from "@/lib/db/repositories/outputRepo";
import { createObjectRecord } from "@/lib/db/repositories/objectRepo";
import { createRelationRecord } from "@/lib/db/repositories/relationRepo";
import { createAnnotationRecord } from "@/lib/db/repositories/annotationRepo";
import { createObject, createRelation, createAnnotation } from "@/lib/dsl/factory";
import { OUTPUT_INSERT_STRATEGIES } from "@/lib/dsl/constants";
import type { CanvasObject } from "@/lib/dsl/types";
import { notFound } from "@/lib/api/response";

type PatchShape = { kind: string; x: number; y: number; w: number; h: number; text?: string };

export const insertSchema = z.object({
  strategy: z.enum(OUTPUT_INSERT_STRATEGIES).default("branch"),
  targetObjectId: z.string().optional(),
  targetRegionId: z.string().optional(),
  newRegionTitle: z.string().optional(),
});

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function markdownToBasicHtml(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const html: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      closeList();
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      closeList();
      const level = heading[1].length;
      html.push(`<h${level}>${escapeHtml(heading[2])}</h${level}>`);
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    if (bullet) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${escapeHtml(bullet[1])}</li>`);
      continue;
    }
    closeList();
    html.push(`<p>${escapeHtml(line)}</p>`);
  }
  closeList();
  return html.join("");
}

function buildRichTextMarkdown(shapes: PatchShape[], fallback: string): string {
  const textShapes = shapes
    .filter((shape) => shape.text?.trim())
    .slice()
    .sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));

  if (textShapes.length === 0) return fallback;

  return textShapes
    .map((shape) => shape.text?.trim() ?? "")
    .filter(Boolean)
    .join("\n\n");
}

function getBoundingPosition(shapes: PatchShape[]) {
  const usable = shapes.filter((shape) => shape.text?.trim());
  if (usable.length === 0) return { x: 120, y: 120, width: 520, height: 360 };
  const minX = Math.min(...usable.map((shape) => shape.x));
  const minY = Math.min(...usable.map((shape) => shape.y));
  const maxX = Math.max(...usable.map((shape) => shape.x + shape.w));
  const maxY = Math.max(...usable.map((shape) => shape.y + shape.h));
  return {
    x: minX,
    y: minY,
    width: Math.max(460, maxX - minX),
    height: Math.max(260, maxY - minY),
  };
}

function parseMermaidStructure(mermaid: string) {
  const nodes = new Map<string, { id: string; label: string; type?: string }>();
  const edges: Array<{ from: string; to: string; label?: string }> = [];
  const edgePattern = /([A-Za-z][\w-]*)(?:\[[^\]]+\]|\([^)]+\)|\{[^}]+\})?\s*-{1,2}(?:>|\|([^|]+)\|>)\s*([A-Za-z][\w-]*)(?:\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\})?/g;
  const nodePattern = /([A-Za-z][\w-]*)(?:\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\})/g;

  for (const line of mermaid.split(/\r?\n/)) {
    let nodeMatch: RegExpExecArray | null;
    while ((nodeMatch = nodePattern.exec(line))) {
      const id = nodeMatch[1];
      const label = nodeMatch[2] ?? nodeMatch[3] ?? nodeMatch[4] ?? id;
      nodes.set(id, { id, label });
    }

    let edgeMatch: RegExpExecArray | null;
    while ((edgeMatch = edgePattern.exec(line))) {
      const from = edgeMatch[1];
      const to = edgeMatch[3];
      const label = edgeMatch[2]?.trim();
      if (!nodes.has(from)) nodes.set(from, { id: from, label: from });
      if (!nodes.has(to)) {
        const toLabel = edgeMatch[4] ?? edgeMatch[5] ?? edgeMatch[6] ?? to;
        nodes.set(to, { id: to, label: toLabel });
      }
      edges.push({ from, to, ...(label ? { label } : {}) });
    }
  }

  return {
    nodes: [...nodes.values()],
    edges,
  };
}

export async function insertOutputIntoCanvas(
  outputId: string,
  body: z.infer<typeof insertSchema>,
) {
  const output = await getOutputById(outputId);
  if (!output) throw notFound("Output");

  const canvas = await getCanvasById(output.canvas_id);
  if (!canvas) throw notFound("Canvas");

  const sourceObject = body.targetObjectId
    ? canvas.objects.find((o) => o.id === body.targetObjectId)
    : canvas.objects.find((o) => o.id === output.source.selection_id) ?? null;

  // Calculate next free position — stagger new objects so they don't pile up.
  const basePos = sourceObject?.position ?? { x: 100, y: 100, width: 360, height: 240 };
  let position = { ...basePos, x: basePos.x + basePos.width + 60, y: basePos.y };
  if (body.strategy === "replace" && sourceObject) {
    position = { ...sourceObject.position };
  }

  // If no source object, find a free spot on the canvas (avoid overlapping existing objects)
  if (!sourceObject) {
    const existing = canvas.objects.map((o) => o.position);
    // Try a grid layout: 3 columns, spacing 60px
    const colWidth = 420;
    const rowHeight = 520;
    const startX = 100;
    const startY = 100;
    let found = false;
    for (let row = 0; row < 20 && !found; row++) {
      for (let col = 0; col < 3 && !found; col++) {
        const testX = startX + col * (colWidth + 60);
        const testY = startY + row * (rowHeight + 60);
        const testRect = { x: testX, y: testY, w: colWidth, h: rowHeight };
        const overlaps = existing.some((p) => {
          return !(testX + testRect.w < p.x || p.x + p.width < testX ||
                   testY + testRect.h < p.y || p.y + p.height < testY);
        });
        if (!overlaps) {
          position = { x: testX, y: testY, width: colWidth, height: 400 };
          found = true;
        }
      }
    }
  }

  // image_generation outputs become `image` objects; everything else becomes
  // an `output` card.
  const isImageOutput = output.type === "image_generation";
  const imageBody = output.content.body as {
    generated_images?: Array<{ url: string }>;
    prompt?: string;
  };
  const firstImageUrl = imageBody.generated_images?.[0]?.url;

  // canvas_patch outputs: insert each shape as a separate object
  if (output.type === "canvas_patch") {
    const patchBody = output.content.body as {
      shapes?: PatchShape[];
      arrows?: Array<{ from: number; to: number; label?: string }>;
      image_prompt?: string;
      generated_image_url?: string;
    };
    const shapes = patchBody.shapes ?? [];
    const createdObjectIds: string[] = [];

    if (patchBody.generated_image_url) {
      // Find a free position for the image
      const existing = canvas.objects.map((o) => o.position);
      const colWidth = 460;
      const rowHeight = 460;
      const startX = 100;
      const startY = 100;
      let imgPos = { x: startX, y: startY, width: 400, height: 400 };
      for (let row = 0; row < 20; row++) {
        for (let col = 0; col < 3; col++) {
          const testX = startX + col * (colWidth + 60);
          const testY = startY + row * (rowHeight + 60);
          const overlaps = existing.some((p) =>
            !(testX + 400 < p.x || p.x + p.width < testX ||
              testY + 400 < p.y || p.y + p.height < testY));
          if (!overlaps) {
            imgPos = { x: testX, y: testY, width: 400, height: 400 };
            row = 20; break;
          }
        }
      }
      const imgObj = createObject({
        canvasId: output.canvas_id,
        type: "image",
        title: "AI 生成图片",
        position: imgPos,
        content: {
          kind: "image",
          url: patchBody.generated_image_url,
          width: 1024,
          height: 1024,
          alt: patchBody.image_prompt ?? "",
        },
        metadata: { created_by: "agent", source_output_id: output.id, source_agent_run_id: output.agent_run_id },
      });
      const imgRecord = await createObjectRecord(imgObj);
      createdObjectIds.push(imgRecord.id);
    }

    const textShapes = shapes.filter((shape) => shape.text?.trim());
    if (textShapes.length > 0) {
      const markdown = buildRichTextMarkdown(textShapes, output.content.markdown || output.content.summary);
      const plainText = markdown.replace(/[#*_`>-]/g, "").trim();
      const richTextObj = createObject({
        canvasId: output.canvas_id,
        type: "rich_text",
        title: output.title || plainText.slice(0, 40) || "AI 文档",
        position: getBoundingPosition(textShapes),
        content: {
          kind: "rich_text",
          markdown,
          html: markdownToBasicHtml(markdown),
          plain_text: plainText,
        },
        metadata: {
          created_by: "agent",
          source_output_id: output.id,
          source_agent_run_id: output.agent_run_id,
          merged_text_shapes: textShapes.length,
        },
      });
      const record = await createObjectRecord(richTextObj);
      createdObjectIds.push(record.id);
    }

    for (const shape of shapes.filter((item) => !item.text?.trim())) {
      const obj = createObject({
        canvasId: output.canvas_id,
        type: "shape",
        title: shape.kind === "text" ? "文本" : "图形",
        position: { x: shape.x, y: shape.y, width: shape.w, height: shape.h },
        content: {
          kind: "shape",
          shape_type: shape.kind === "ellipse" ? "ellipse" : shape.kind === "line" ? "line" : "rect",
          props: {},
        },
        metadata: { created_by: "agent", source_output_id: output.id, source_agent_run_id: output.agent_run_id, shape_kind: shape.kind },
      });
      const record = await createObjectRecord(obj);
      createdObjectIds.push(record.id);
    }

    for (const arrow of patchBody.arrows ?? []) {
      if (arrow.from >= 0 && arrow.to >= 0 && arrow.from < createdObjectIds.length && arrow.to < createdObjectIds.length) {
        const rel = createRelation({
          canvasId: output.canvas_id,
          fromObjectId: createdObjectIds[arrow.from],
          toObjectId: createdObjectIds[arrow.to],
          type: "depends_on",
          label: arrow.label ?? "",
        });
        await createRelationRecord(rel);
      }
    }

    const updatedOutput = await updateOutput(outputId, { status: "inserted" });

    // Only create a summary "output card" if we didn't insert any visual content
    // (no image, no shapes). Otherwise the image/shapes ARE the content.
    if (patchBody.generated_image_url || shapes.length > 0) {
      return { object: null, relations: [], output: updatedOutput };
    }

    const summaryObj = await createObjectRecord(createObject({
      canvasId: output.canvas_id,
      type: "output",
      title: output.title,
      position: { x: 100, y: 100, width: 300, height: 120 },
      content: { kind: "output", output_id: output.id, rendered_summary: output.content.summary },
      metadata: { created_by: "agent", source_output_id: output.id },
    }));
    return { object: summaryObj, relations: [], output: updatedOutput };
  }

  // diagram outputs: create a diagram object (mermaid_code stored, rendered client-side)
  if (output.type === "diagram") {
    const diagBody = output.content.body as { mermaid_code?: string; diagram_type?: string; summary?: string };
    const structure = parseMermaidStructure(diagBody.mermaid_code ?? "");
    // Find a free position on the canvas
    const existing = canvas.objects.map((o) => o.position);
    const colWidth = 400;
    const rowHeight = 550;
    const startX = 100;
    const startY = 100;
    let diagPos = { x: startX, y: startY, width: 350, height: 450 };
    for (let row = 0; row < 20; row++) {
      for (let col = 0; col < 3; col++) {
        const testX = startX + col * (colWidth + 60);
        const testY = startY + row * (rowHeight + 60);
        const overlaps = existing.some((p) =>
          !(testX + 350 < p.x || p.x + p.width < testX ||
            testY + 450 < p.y || p.y + p.height < testY));
        if (!overlaps) {
          diagPos = { x: testX, y: testY, width: 350, height: 450 };
          row = 20; break;
        }
      }
    }
    const obj = createObject({
      canvasId: output.canvas_id,
      type: "diagram",
      title: output.title,
      position: diagPos,
      content: {
        kind: "diagram",
        mermaid_code: diagBody.mermaid_code ?? "",
        diagram_type: diagBody.diagram_type,
        summary: diagBody.summary,
        nodes: structure.nodes,
        edges: structure.edges,
      },
      metadata: {
        created_by: "agent",
        source_output_id: output.id,
        source_agent_run_id: output.agent_run_id,
      },
    });
    const record = await createObjectRecord(obj);
    const updatedOutput = await updateOutput(outputId, { status: "inserted" });
    return { object: record, relations: [], output: updatedOutput };
  }

  const outputObject: CanvasObject = isImageOutput && firstImageUrl
    ? createObject({
        canvasId: output.canvas_id,
        type: "image",
        title: output.title,
        position: { ...position, width: 400, height: 400 },
        content: {
          kind: "image",
          url: firstImageUrl,
          width: 1024,
          height: 1024,
          alt: imageBody.prompt ?? output.title,
        },
        metadata: {
          created_by: "agent",
          source_output_id: output.id,
          source_agent_run_id: output.agent_run_id,
        },
      })
    : createObject({
        canvasId: output.canvas_id,
        type: "output",
        title: output.title,
        position,
        content: {
          kind: "output",
          output_id: output.id,
          rendered_summary: output.content.summary,
        },
        metadata: {
          created_by: "agent",
          source_output_id: output.id,
          source_agent_run_id: output.agent_run_id,
        },
      });

  const createdObject = await createObjectRecord(outputObject);

  const createdRelationIds: string[] = [];
  if (sourceObject && body.strategy !== "replace") {
    const relation = createRelation({
      canvasId: output.canvas_id,
      fromObjectId: sourceObject.id,
      toObjectId: createdObject.id,
      type: "derived_from",
      label: `由 ${output.source.agent_id} 生成`,
    });
    const createdRelation = await createRelationRecord(relation);
    createdRelationIds.push(createdRelation.id);
  }

  const updatedOutput = await updateOutput(outputId, {
    status: "inserted",
    relationsGenerated: createdRelationIds,
  });

  // Create suggested annotations
  if (output.content.suggested_annotations) {
    for (const sug of output.content.suggested_annotations) {
      const ann = createAnnotation({
        canvasId: output.canvas_id,
        target: { scope: sug.target_scope, ids: sug.target_ids },
        intentType: sug.intent_type,
        text: sug.text,
        persistent: sug.persistent ?? false,
        detectedBy: "auto",
      });
      await createAnnotationRecord(ann);
    }
  }

  return {
    object: createdObject,
    relations: createdRelationIds,
    output: updatedOutput,
  };
}
