"use client";

// CanvasBoard — tldraw canvas with live two-way sync to DSL.
//
// Key design:
//   - On mount: hydrate tldraw from DSL objects (one-time, full)
//   - After that: NO full rebuild. Only incremental patches.
//   - tldraw → DSL: when user draws/edits/deletes, sync to DSL (persist)
//   - DSL → tldraw: when Agent produces new objects, insert as new shapes
//
// This means the user can freely edit on the canvas without their work
// being wiped out.

import { Tldraw, type Editor, createShapeId, toRichText, type TLShape } from "tldraw";
import { useEffect, useRef, useCallback } from "react";
import "tldraw/tldraw.css";
import { useCanvasStore } from "@/stores/canvasStore";
import type { CanvasObject } from "@/lib/dsl/types";
import { makeId } from "@/lib/utils/cn";

// tldraw 5.x requires shape IDs to be branded as `shape:xxx`.
function dslIdToShapeId(dslId: string) {
  return createShapeId(dslId);
}
function shapeIdToDslId(shapeId: string): string {
  const str = String(shapeId);
  return str.startsWith("shape:") ? str.slice(6) : str;
}

function richTextPreview(obj: CanvasObject): string {
  if (obj.content.kind !== "rich_text") return "";
  const text = obj.content.plain_text || obj.content.markdown.replace(/[#*_`>-]/g, "").trim();
  return `📄 ${obj.title}\n\n${text}`.slice(0, 1800);
}

// Convert a tldraw shape back to DSL object fields
function shapeToDslFields(shape: TLShape, editor?: Editor): { title: string; content: CanvasObject["content"]; width: number; height: number } {
  const props = (shape.props ?? {}) as Record<string, unknown>;
  if (shape.type === "text") {
    // Extract plain text from richText
    const richText = props.richText as { content?: Array<{ content?: Array<{ text?: string }> }> } | undefined;
    const text = richText?.content
      ?.map((para) => para.content?.map((t) => t.text ?? "").join("") ?? "")
      .join("\n") ?? "";
    return {
      title: text.slice(0, 40) || "文本",
      content: { kind: "text", text, format: "plain" },
      width: typeof props.w === "number" ? props.w : 200,
      height: typeof props.h === "number" ? props.h : 80,
    };
  }
  // image shape → image content (pull url from the linked asset)
  if (shape.type === "image" && editor) {
    const assetId = props.assetId as string | undefined;
    let url = "";
    let w = typeof props.w === "number" ? props.w : 400;
    let h = typeof props.h === "number" ? props.h : 400;
    if (assetId) {
      try {
        const asset = editor.getAsset(assetId as never) as { props?: Record<string, unknown> } | undefined;
        const assetProps = (asset?.props ?? {}) as Record<string, unknown>;
        url = String(assetProps.src ?? "");
        if (typeof assetProps.w === "number") w = assetProps.w;
        if (typeof assetProps.h === "number") h = assetProps.h;
      } catch { /* ignore */ }
    }
    return {
      title: "图片",
      content: { kind: "image", url, width: w, height: h },
      width: w,
      height: h,
    };
  }
  // geo shape → code content placeholder (so it persists as a "box")
  return {
    title: "图形",
    content: { kind: "text", text: "", format: "plain" },
    width: typeof props.w === "number" ? props.w : 200,
    height: typeof props.h === "number" ? props.h : 200,
  };
}

export function CanvasBoard({ canvasId }: { canvasId: string }) {
  const editorRef = useRef<Editor | null>(null);
  const canvas = useCanvasStore((s) => s.canvas);
  const loadCanvas = useCanvasStore((s) => s.loadCanvas);
  const addObject = useCanvasStore((s) => s.addObject);
  const updateObject = useCanvasStore((s) => s.updateObject);
  const deleteObject = useCanvasStore((s) => s.deleteObject);
  const setSelectedObjectIds = useCanvasStore((s) => s.setSelectedObjectIds);

  // Flags to prevent sync loops
  const isHydrating = useRef(false);
  const isApplyingExternalChange = useRef(false);
  const lastSyncedRef = useRef<number>(0);
  const knownShapeIds = useRef<Set<string>>(new Set()); // shape ids we've seen
  const lastSelectionRef = useRef<string>(""); // prevent re-renders when selection unchanged
  const pendingCreates = useRef<Set<string>>(new Set()); // dsl ids being created (dedupe)
  // Map from tldraw-generated shape id → DSL id, for user-drawn shapes.
  // DSL-created shapes use shape:obj.id (extractable from the id itself),
  // but user-drawn shapes get a random tldraw id that we must link via this map.
  // We deliberately do NOT rewrite shape ids in beforeCreate — tldraw's state
  // machine holds the original id during drag and crashes with "Shape not found"
  // if you change it.
  const shapeIdToDslIdMap = useRef<Map<string, string>>(new Map());

  // Resolve a tldraw shape to its DSL id. Checks the map first (user-drawn),
  // then falls back to extracting from the shape id (DSL-created: shape:obj_xxx).
  const getDslIdForShape = useCallback((shape: TLShape): string => {
    const idStr = String(shape.id);
    const mapped = shapeIdToDslIdMap.current.get(idStr);
    if (mapped) return mapped;
    const extracted = shapeIdToDslId(idStr);
    return extracted;
  }, []);

  useEffect(() => {
    loadCanvas(canvasId);
  }, [canvasId, loadCanvas]);

  // ─── One-time hydration on mount / canvas load ───
  const hydrate = useCallback(async (editor: Editor) => {
    if (!canvas) return;
    isHydrating.current = true;
    try {
      // Clear existing shapes
      const currentShapeIds = [...editor.getCurrentPageShapeIds()];
      if (currentShapeIds.length > 0) {
        editor.deleteShapes(currentShapeIds as never);
      }
      // First pass: create image assets for image AND diagram objects
      const assetIdMap = new Map<string, string>();
      const imageObjects = canvas.objects.filter((o) => o.content.kind === "image");
      const diagramObjects = canvas.objects.filter((o) => o.content.kind === "diagram");
      if (imageObjects.length > 0 || diagramObjects.length > 0) {
        const assets = [];
        for (const obj of imageObjects) {
          const assetId = `asset:${obj.id}` as never;
          assetIdMap.set(obj.id, String(assetId));
          const url = obj.content.kind === "image" ? obj.content.url : "";
          assets.push({
            id: assetId,
            typeName: "asset",
            type: "image",
            props: {
              name: obj.title,
              src: url,
              w: obj.position.width,
              h: obj.position.height,
              mimeType: url.endsWith(".svg") ? "image/svg+xml" : "image/png",
              isAnimated: false,
            },
            meta: {},
          });
        }
        for (const obj of diagramObjects) {
          // Render mermaid → SVG on client, get actual dimensions
          const mermaidCode = obj.content.kind === "diagram" ? obj.content.mermaid_code : "";
          let svgDataUrl = "";
          let svgW = obj.position.width;
          let svgH = obj.position.height;
          try {
            const { renderMermaid, scaleToFit } = await import("@/lib/mermaid/client-renderer");
            const result = await renderMermaid(mermaidCode);
            svgDataUrl = result.svgDataUrl;
            // Scale to fit but preserve aspect ratio
            const fitted = scaleToFit(result.width, result.height);
            svgW = fitted.width;
            svgH = fitted.height;
          } catch (e) {
            console.error("mermaid render failed for", obj.id, e);
          }
          const assetId = `asset:${obj.id}` as never;
          assetIdMap.set(obj.id, String(assetId));
          assets.push({
            id: assetId,
            typeName: "asset",
            type: "image",
            props: {
              name: obj.title,
              src: svgDataUrl,
              w: svgW,
              h: svgH,
              mimeType: "image/svg+xml",
              isAnimated: false,
            },
            meta: {},
          });
          // Store dimensions for shape creation
          (obj as { _renderedW?: number; _renderedH?: number })._renderedW = svgW;
          (obj as { _renderedW?: number; _renderedH?: number })._renderedH = svgH;
        }
        editor.createAssets(assets as never);
      }
      // Second pass: create shapes
      const shapes = canvas.objects.map((obj) => {
        const { x, y, width, height } = obj.position;
        const id = dslIdToShapeId(obj.id);
        knownShapeIds.current.add(String(id));
        if (obj.content.kind === "text") {
          return {
            id,
            type: "text",
            x,
            y,
            props: { richText: toRichText(obj.content.text.slice(0, 2000)) },
          };
        }
        if (obj.content.kind === "rich_text") {
          return {
            id,
            type: "text",
            x,
            y,
            props: { richText: toRichText(richTextPreview(obj)) },
          };
        }
        if (obj.content.kind === "image" || obj.content.kind === "diagram") {
          const assetId = assetIdMap.get(obj.id);
          // For diagrams, use the rendered SVG dimensions (preserves aspect ratio)
          const renderedW = (obj as { _renderedW?: number })._renderedW;
          const renderedH = (obj as { _renderedH?: number })._renderedH;
          return {
            id,
            type: "image",
            x,
            y,
            props: {
              assetId,
              w: renderedH && renderedW ? renderedW : width,
              h: renderedH && renderedW ? renderedH : height,
            },
            meta: {},
          };
        }
        // output kind → text shape with summary
        if (obj.content.kind === "output") {
          return {
            id,
            type: "text",
            x,
            y,
            props: { richText: toRichText(`📋 ${obj.title}\n\n${obj.content.rendered_summary ?? ""}`.slice(0, 2000)) },
          };
        }
        if (obj.content.kind === "shape") {
          return {
            id,
            type: "geo",
            x,
            y,
            props: {
              w: width,
              h: height,
              geo: obj.content.shape_type === "ellipse" ? "ellipse" : "rectangle",
            },
          };
        }
        return {
          id,
          type: "geo",
          x,
          y,
          props: { w: width, h: height, geo: "rectangle" },
        };
      });
      if (shapes.length > 0) {
        editor.createShapes(shapes as never);
      }
    } finally {
      isHydrating.current = false;
    }
  }, [canvas]);

  // ─── tldraw → DSL: new shape created by user → create DSL object ───
  // Strategy: let tldraw use its own generated shape id (do NOT rewrite it —
  // rewriting breaks the drag state machine). In afterCreate, create a DSL
  // object with a new obj_xxx id and record the mapping shape.id → dslId.
  const handleNewShape = useCallback(async (editor: Editor, shape: TLShape) => {
    if (isHydrating.current || isApplyingExternalChange.current) return;

    // Already linked to a DSL object? skip
    const existingDslId = shapeIdToDslIdMap.current.get(String(shape.id));
    if (existingDslId) return;
    // Shape id already encodes a DSL id (DSL-created shape, e.g. on reload)? skip
    const extracted = shapeIdToDslId(String(shape.id));
    if (extracted.startsWith("obj_")) return;

    // Convert tldraw shape → DSL fields and create object with a NEW dsl id
    const fields = shapeToDslFields(shape, editor);

    // For images: if url is empty (asset not loaded yet), skip — will be picked
    // up by syncShapeToDsl when the asset loads and the shape changes.
    if (fields.content.kind === "image" && !fields.content.url) return;

    const newDslId = makeId("obj", 12);
    pendingCreates.current.add(newDslId);
    try {
      isApplyingExternalChange.current = true;
      // Record the mapping BEFORE creating the DSL object, so the DSL→tldraw
      // effect (which runs when canvas.objects changes) can find the shape.
      shapeIdToDslIdMap.current.set(String(shape.id), newDslId);
      await addObject({
        id: newDslId,
        type: fields.content.kind === "text" ? "text"
          : fields.content.kind === "image" ? "image"
          : "shape",
        title: fields.title,
        content: fields.content,
        position: {
          x: shape.x,
          y: shape.y,
          width: fields.width,
          height: fields.height,
          rotation: shape.rotation,
        },
      });
    } finally {
      pendingCreates.current.delete(newDslId);
      isApplyingExternalChange.current = false;
    }
  }, [canvas, addObject]);

  // ─── tldraw → DSL: sync shape changes (create/move/resize/text edit) ───
  const syncShapeToDsl = useCallback((editor: Editor, shape: TLShape) => {
    if (isHydrating.current || isApplyingExternalChange.current) return;
    const dslId = getDslIdForShape(shape);
    if (!dslId.startsWith("obj_")) return; // only sync DSL-owned shapes

    const now = Date.now();
    if (now - lastSyncedRef.current < 300) return;
    lastSyncedRef.current = now;

    const fields = shapeToDslFields(shape, editor);

    // If DSL object doesn't exist yet (e.g., image was skipped because url was
    // empty when first created), try to create it now if we have valid data.
    const dslObj = canvas?.objects.find((o) => o.id === dslId);
    if (!dslObj) {
      // For images: only create if url is now available
      if (fields.content.kind === "image" && fields.content.url) {
        void handleNewShape(editor, shape);
      }
      return;
    }

    const posChanged = shape.x !== dslObj.position.x || shape.y !== dslObj.position.y;
    const sizeChanged = fields.width !== dslObj.position.width || fields.height !== dslObj.position.height;
    const isRichTextObject = dslObj.content.kind === "rich_text";
    const textChanged = !isRichTextObject
      && fields.content.kind === "text"
      && fields.content.text !== (dslObj.content.kind === "text" ? dslObj.content.text : "");
    const imageChanged = fields.content.kind === "image"
      && (dslObj.content.kind !== "image"
        || (dslObj.content.kind === "image" && dslObj.content.url !== fields.content.url));

    if (posChanged || sizeChanged || textChanged || imageChanged) {
      updateObject(dslId, {
        position: {
          x: shape.x,
          y: shape.y,
          width: fields.width,
          height: fields.height,
          rotation: shape.rotation,
        },
        ...((textChanged || imageChanged) ? { content: fields.content, title: fields.title } : {}),
      });
    }
  }, [canvas, updateObject, handleNewShape]);

  // ─── tldraw → DSL: shape deleted by user ───
  const handleDeletedShape = useCallback((shape: TLShape) => {
    if (isHydrating.current || isApplyingExternalChange.current) return;
    const idStr = String(shape.id);
    knownShapeIds.current.delete(idStr);
    const dslId = getDslIdForShape(shape);
    shapeIdToDslIdMap.current.delete(idStr);
    if (!dslId.startsWith("obj_")) return;
    deleteObject(dslId);
  }, [deleteObject, getDslIdForShape]);

  // ─── DSL → tldraw: Agent produced new objects → insert as shapes ───
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !canvas) return;
    if (isHydrating.current) return;

    // Find DSL objects that don't have corresponding shapes yet.
    // A shape corresponds to a DSL object if either:
    //  - the shape id encodes it (shape:obj.id — DSL-created shape), or
    //  - the shapeIdToDslIdMap links it (user-drawn shape linked in afterCreate)
    const existingDslIds = new Set<string>();
    for (const shape of editor.getCurrentPageShapes()) {
      const idStr = String(shape.id);
      const mapped = shapeIdToDslIdMap.current.get(idStr);
      if (mapped) existingDslIds.add(mapped);
      else {
        const extracted = shapeIdToDslId(idStr);
        if (extracted.startsWith("obj_")) existingDslIds.add(extracted);
      }
    }
    const newObjects = canvas.objects.filter(
      (obj) => !existingDslIds.has(obj.id),
    );

    if (newObjects.length === 0) return;

    isApplyingExternalChange.current = true;
    (async () => {
      try {
        // Create image assets for new image AND diagram objects
        const assetIdMap = new Map<string, string>();
        const newImageObjects = newObjects.filter((o) => o.content.kind === "image");
        const newDiagramObjects = newObjects.filter((o) => o.content.kind === "diagram");
        if (newImageObjects.length > 0 || newDiagramObjects.length > 0) {
          const assets = [];
          for (const obj of newImageObjects) {
            const assetId = `asset:${obj.id}` as never;
            assetIdMap.set(obj.id, String(assetId));
            const url = obj.content.kind === "image" ? obj.content.url : "";
            assets.push({
              id: assetId,
              typeName: "asset",
              type: "image",
              props: {
                name: obj.title,
                src: url,
                w: obj.position.width,
                h: obj.position.height,
                mimeType: url.endsWith(".svg") ? "image/svg+xml" : "image/png",
                isAnimated: false,
              },
              meta: {},
            });
          }
          for (const obj of newDiagramObjects) {
            const mermaidCode = obj.content.kind === "diagram" ? obj.content.mermaid_code : "";
            let svgDataUrl = "";
            let svgW = obj.position.width;
            let svgH = obj.position.height;
            try {
              const { renderMermaid, scaleToFit } = await import("@/lib/mermaid/client-renderer");
              const result = await renderMermaid(mermaidCode);
              svgDataUrl = result.svgDataUrl;
              const fitted = scaleToFit(result.width, result.height);
              svgW = fitted.width;
              svgH = fitted.height;
            } catch (e) {
              console.error("mermaid render failed for", obj.id, e);
            }
            const assetId = `asset:${obj.id}` as never;
            assetIdMap.set(obj.id, String(assetId));
            assets.push({
              id: assetId,
              typeName: "asset",
              type: "image",
              props: {
                name: obj.title,
                src: svgDataUrl,
                w: svgW,
                h: svgH,
                mimeType: "image/svg+xml",
                isAnimated: false,
              },
              meta: {},
            });
            (obj as { _renderedW?: number; _renderedH?: number })._renderedW = svgW;
            (obj as { _renderedW?: number; _renderedH?: number })._renderedH = svgH;
          }
          editor.createAssets(assets as never);
        }
        // Create shapes
        const shapes = newObjects.map((obj) => {
          const { x, y, width, height } = obj.position;
          const id = dslIdToShapeId(obj.id);
          knownShapeIds.current.add(String(id));
          if (obj.content.kind === "text") {
            return {
              id,
              type: "text",
              x,
              y,
              props: { richText: toRichText(obj.content.text.slice(0, 2000)) },
            };
          }
          if (obj.content.kind === "rich_text") {
            return {
              id,
              type: "text",
              x,
              y,
              props: { richText: toRichText(richTextPreview(obj)) },
            };
          }
          if (obj.content.kind === "image" || obj.content.kind === "diagram") {
            const assetId = assetIdMap.get(obj.id);
            // For diagrams, use the rendered SVG dimensions (preserves aspect ratio)
            const renderedW = (obj as { _renderedW?: number })._renderedW;
            const renderedH = (obj as { _renderedH?: number })._renderedH;
            return {
              id,
              type: "image",
              x,
              y,
              props: {
                assetId,
                w: renderedW && renderedH ? renderedW : width,
                h: renderedW && renderedH ? renderedH : height,
              },
              meta: {},
            };
          }
          if (obj.content.kind === "output") {
            return {
              id,
              type: "text",
              x,
              y,
              props: { richText: toRichText(`📋 ${obj.title}\n\n${obj.content.rendered_summary ?? ""}`.slice(0, 2000)) },
            };
          }
          if (obj.content.kind === "shape") {
            return {
              id,
              type: "geo",
              x,
              y,
              props: {
                w: width,
                h: height,
                geo: obj.content.shape_type === "ellipse" ? "ellipse" : "rectangle",
              },
            };
          }
          return {
            id,
            type: "geo",
            x,
            y,
            props: { w: width, h: height, geo: "rectangle" },
          };
        });
        editor.createShapes(shapes as never);
      } finally {
        isApplyingExternalChange.current = false;
      }
    })();
  }, [canvas]);

  // ─── Setup all listeners ───
  const setupListeners = useCallback((editor: Editor) => {
    const disposers: Array<() => void> = [];

    // AFTER create: if the shape has no DSL object yet, create one and link
    // it via the shapeIdToDslIdMap. We do NOT rewrite the shape id in
    // beforeCreate — tldraw's drag state machine holds the original id and
    // throws "Shape not found" if you change it.
    try {
      disposers.push(
        editor.sideEffects.registerAfterCreateHandler?.("shape", (shape: TLShape) => {
          void handleNewShape(editor, shape);
        }) as () => void,
      );
    } catch (e) { console.warn("afterCreate handler failed", e); }

    // Shape changes (move/resize/text edit)
    try {
      disposers.push(
        editor.sideEffects.registerAfterChangeHandler("shape", (_prev: unknown, next: TLShape) => {
          syncShapeToDsl(editor, next);
          return next;
        }) as () => void,
      );
    } catch (e) { console.warn("change handler failed", e); }

    // Shape deletions
    try {
      disposers.push(
        editor.sideEffects.registerAfterDeleteHandler?.("shape", (deleted: TLShape) => {
          handleDeletedShape(deleted);
        }) as () => void,
      );
    } catch (e) { console.warn("delete handler failed", e); }

    // Selection → DSL (with diff to avoid re-renders)
    const updateSelection = () => {
      const ids = editor.getSelectedShapeIds();
      const dslIds = ids
        .map((sid) => {
          const idStr = String(sid);
          return shapeIdToDslIdMap.current.get(idStr) ?? shapeIdToDslId(idStr);
        })
        .filter((id) => id.startsWith("obj_"))
        .sort()
        .join(",");
      // Only set if selection actually changed
      if (dslIds !== lastSelectionRef.current) {
        lastSelectionRef.current = dslIds;
        setSelectedObjectIds(new Set(dslIds ? dslIds.split(",") : []));
      }
    };

    try {
      disposers.push(
        editor.sideEffects.registerAfterChangeHandler("instance_page_state" as never, updateSelection) as () => void,
      );
    } catch (e) { console.warn("selection handler failed", e); }

    // Selection poll fallback (500ms, diff-guarded)
    const interval = setInterval(updateSelection, 500);
    disposers.push(() => clearInterval(interval));

    return () => disposers.forEach((d) => d());
  }, [handleNewShape, syncShapeToDsl, handleDeletedShape, setSelectedObjectIds, getDslIdForShape]);

  return (
    <div className="relative h-full w-full">
      <Tldraw
        onMount={(editor) => {
          editorRef.current = editor;
          hydrate(editor);
          setupListeners(editor);
        }}
      />
    </div>
  );
}
