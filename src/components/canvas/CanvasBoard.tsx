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

import { Tldraw, type Editor, Box, createShapeId, toRichText, type TLShape } from "tldraw";
import { useEffect, useRef, useCallback, useMemo, useState, type PointerEvent } from "react";
import "tldraw/tldraw.css";
import { useCanvasStore } from "@/stores/canvasStore";
import { api } from "@/lib/api/client";
import type { CanvasObject } from "@/lib/dsl/types";
import type { ShapeType } from "@/lib/dsl/constants";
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
function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function inferShapeType(shape: TLShape): ShapeType {
  const props = asRecord(shape.props);
  if (shape.type === "arrow" || shape.type === "line" || shape.type === "draw") return "line";
  if (shape.type === "geo" && props.geo === "ellipse") return "ellipse";
  return "rect";
}

function makeShapeContent(shape: TLShape): CanvasObject["content"] {
  const props = asRecord(shape.props);
  return {
    kind: "shape",
    shape_type: inferShapeType(shape),
    props: {
      tldrawType: shape.type,
      ...props,
    },
  };
}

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
      } catch { /* ignore */ }
    }
    return {
      title: "图片",
      content: { kind: "image", url, width: w, height: h },
      width: w,
      height: h,
    };
  }
  // tldraw shape → DSL shape content. Keep the original tldraw props so
  // rectangles, ellipses, arrows, and other manual drawings can round-trip.
  return {
    title: "图形",
    content: makeShapeContent(shape),
    width: typeof props.w === "number" ? props.w : 200,
    height: typeof props.h === "number" ? props.h : 200,
  };
}

function objectTypeForContent(content: CanvasObject["content"]): CanvasObject["type"] {
  if (content.kind === "text") return "text";
  if (content.kind === "image") return "image";
  if (content.kind === "shape") return "shape";
  return "shape";
}

type ScreenshotReference = {
  dataUrl: string;
  bbox: { x: number; y: number; width: number; height: number };
  capturedAt: string;
};

type ObjectSyncPatch = {
  title?: string;
  content?: CanvasObject["content"];
  position?: CanvasObject["position"];
  style?: CanvasObject["style"];
};

type Rect = { x: number; y: number; width: number; height: number };
type CanvasAssetStore = {
  upload: (_asset: unknown, file: File) => Promise<{ src: string }>;
  resolve: (asset: { props: { src?: string | null } }) => Promise<string | null>;
};

function rectsIntersect(a: Rect, b: Rect) {
  return a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y;
}

function boxToRect(box: {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  width?: number;
  height?: number;
} | null | undefined): Rect | null {
  if (!box || typeof box.x !== "number" || typeof box.y !== "number") return null;
  const width = typeof box.w === "number" ? box.w : box.width;
  const height = typeof box.h === "number" ? box.h : box.height;
  if (typeof width !== "number" || typeof height !== "number") return null;
  return { x: box.x, y: box.y, width, height };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Cannot read exported image"));
    reader.readAsDataURL(blob);
  });
}

function objectToTldrawShape(obj: CanvasObject, assetId?: string) {
  const { x, y, width, height } = obj.position;
  const id = dslIdToShapeId(obj.id);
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
    const props = asRecord(obj.content.props);
    const tldrawType = typeof props.tldrawType === "string" ? props.tldrawType : "geo";
    const { tldrawType: _tldrawType, ...shapeProps } = props;
    if (tldrawType === "geo") {
      return {
        id,
        type: "geo",
        x,
        y,
        props: {
          ...shapeProps,
          w: typeof shapeProps.w === "number" ? shapeProps.w : width,
          h: typeof shapeProps.h === "number" ? shapeProps.h : height,
          geo: typeof shapeProps.geo === "string"
            ? shapeProps.geo
            : obj.content.shape_type === "ellipse" ? "ellipse" : "rectangle",
        },
      };
    }
    return {
      id,
      type: tldrawType,
      x,
      y,
      props: shapeProps,
    };
  }
  return {
    id,
    type: "geo",
    x,
    y,
    props: { w: width, h: height, geo: "rectangle" },
  };
}

export function CanvasBoard({
  canvasId,
  screenshotCaptureMode = false,
  onScreenshotReferenceCaptured,
  onScreenshotCaptureCancel,
}: {
  canvasId: string;
  screenshotCaptureMode?: boolean;
  onScreenshotReferenceCaptured?: (reference: ScreenshotReference) => void;
  onScreenshotCaptureCancel?: () => void;
}) {
  const editorRef = useRef<Editor | null>(null);
  const captureRootRef = useRef<HTMLDivElement | null>(null);
  const canvas = useCanvasStore((s) => s.canvas);
  const loadCanvas = useCanvasStore((s) => s.loadCanvas);
  const addObject = useCanvasStore((s) => s.addObject);
  const updateObject = useCanvasStore((s) => s.updateObject);
  const deleteObject = useCanvasStore((s) => s.deleteObject);
  const setSelectedObjectIds = useCanvasStore((s) => s.setSelectedObjectIds);

  // Flags to prevent sync loops
  const isHydrating = useRef(false);
  const isApplyingExternalChange = useRef(false);
  const lastSyncedAtRef = useRef<Map<string, number>>(new Map());
  const pendingSyncTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingSyncPatches = useRef<Map<string, ObjectSyncPatch>>(new Map());
  const knownShapeIds = useRef<Set<string>>(new Set()); // shape ids we've seen
  const lastSelectionRef = useRef<string>(""); // prevent re-renders when selection unchanged
  const pendingCreates = useRef<Set<string>>(new Set()); // dsl ids being created (dedupe)
  const [captureStart, setCaptureStart] = useState<{ x: number; y: number } | null>(null);
  const [captureRect, setCaptureRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [captureBusy, setCaptureBusy] = useState(false);
  const [captureError, setCaptureError] = useState("");
  const canvasAssetStore = useMemo<CanvasAssetStore>(() => ({
    upload: async (_asset, file) => {
      const uploaded = await api.uploadImage(file);
      return { src: uploaded.url };
    },
    resolve: async (asset) => {
      const src = asset.props.src;
      return typeof src === "string" && src.length > 0 ? src : null;
    },
  }), []);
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

  useEffect(() => {
    return () => {
      for (const timer of pendingSyncTimers.current.values()) {
        clearTimeout(timer);
      }
      for (const [dslId, patch] of pendingSyncPatches.current.entries()) {
        void updateObject(dslId, patch).catch((err) => {
          console.error("flush pending shape sync failed", err);
        });
      }
      pendingSyncTimers.current.clear();
      pendingSyncPatches.current.clear();
    };
  }, [updateObject]);

  useEffect(() => {
    if (screenshotCaptureMode) {
      setCaptureError("");
      setCaptureStart(null);
      setCaptureRect(null);
    }
  }, [screenshotCaptureMode]);

  const pointFromEvent = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const node = captureRootRef.current;
    if (!node) return { x: 0, y: 0 };
    const bounds = node.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(bounds.width, event.clientX - bounds.left)),
      y: Math.max(0, Math.min(bounds.height, event.clientY - bounds.top)),
    };
  }, []);

  const rectFromPoints = useCallback((a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  }), []);

  const screenRectToPageRect = useCallback((rect: Rect): Rect | null => {
    const editor = editorRef.current;
    const node = captureRootRef.current;
    if (!editor || !node) return null;
    const viewportPageRect = boxToRect(editor.getViewportPageBounds());
    const bounds = node.getBoundingClientRect();
    if (!viewportPageRect || bounds.width <= 0 || bounds.height <= 0) return null;
    return {
      x: viewportPageRect.x + (rect.x / bounds.width) * viewportPageRect.width,
      y: viewportPageRect.y + (rect.y / bounds.height) * viewportPageRect.height,
      width: (rect.width / bounds.width) * viewportPageRect.width,
      height: (rect.height / bounds.height) * viewportPageRect.height,
    };
  }, []);

  const captureRegion = useCallback(async (rect: Rect) => {
    const editor = editorRef.current;
    const node = captureRootRef.current;
    if (!editor || !node || rect.width < 24 || rect.height < 24) {
      setCaptureError("参考区域太小，重新框选一块更大的区域。");
      return;
    }
    setCaptureBusy(true);
    setCaptureError("");
    try {
      const pageRect = screenRectToPageRect(rect);
      if (!pageRect) throw new Error("无法定位画布区域，请重新框选。");

      const shapeIds = editor.getCurrentPageShapesSorted()
        .filter((shape) => {
          const bounds = boxToRect(editor.getShapePageBounds(shape.id as never));
          return bounds ? rectsIntersect(pageRect, bounds) : false;
        })
        .map((shape) => shape.id);

      if (shapeIds.length === 0) {
        setCaptureError("参考区域内没有可截图的图形，重新框选包含图形的区域。");
        return;
      }

      await editor.fonts.loadRequiredFontsForCurrentPage(editor.options.maxFontsToLoadBeforeRender);
      const { blob } = await editor.toImage(shapeIds as never, {
        format: "png",
        background: true,
        bounds: new Box(pageRect.x, pageRect.y, pageRect.width, pageRect.height),
        padding: 0,
        scale: Math.max(1, Math.min(window.devicePixelRatio || 1, 2)),
      } as never);

      onScreenshotReferenceCaptured?.({
        dataUrl: await blobToDataUrl(blob),
        bbox: rect,
        capturedAt: new Date().toISOString(),
      });
      setCaptureStart(null);
      setCaptureRect(null);
    } catch (err) {
      console.error("capture screenshot region failed", err);
      setCaptureError(err instanceof Error ? err.message : "截图失败，请重新框选。");
    } finally {
      setCaptureBusy(false);
    }
  }, [onScreenshotReferenceCaptured, screenRectToPageRect]);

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
        const shape = objectToTldrawShape(obj, assetIdMap.get(obj.id));
        knownShapeIds.current.add(String(shape.id));
        return shape;
      });
      if (shapes.length > 0) {
        editor.createShapes(shapes as never);
      }
    } finally {
      isHydrating.current = false;
    }
  }, [canvas]);

  const flushObjectSync = useCallback((dslId: string, patch: ObjectSyncPatch) => {
    const timer = pendingSyncTimers.current.get(dslId);
    if (timer) {
      clearTimeout(timer);
      pendingSyncTimers.current.delete(dslId);
    }
    pendingSyncPatches.current.delete(dslId);
    lastSyncedAtRef.current.set(dslId, Date.now());
    void updateObject(dslId, patch).catch((err) => {
      console.error("sync shape to DSL failed", err);
    });
  }, [updateObject]);

  const scheduleObjectSync = useCallback((dslId: string, patch: ObjectSyncPatch) => {
    pendingSyncPatches.current.set(dslId, patch);

    const now = Date.now();
    const lastSyncedAt = lastSyncedAtRef.current.get(dslId) ?? 0;
    const remainingMs = Math.max(0, 300 - (now - lastSyncedAt));

    const run = () => {
      const latestPatch = pendingSyncPatches.current.get(dslId);
      if (!latestPatch) return;
      flushObjectSync(dslId, latestPatch);
    };

    if (remainingMs === 0) {
      run();
      return;
    }

    if (!pendingSyncTimers.current.has(dslId)) {
      pendingSyncTimers.current.set(dslId, setTimeout(run, remainingMs));
    }
  }, [flushObjectSync]);

  const scheduleFinalCreateSync = useCallback((editor: Editor, shapeId: TLShape["id"], dslId: string) => {
    window.setTimeout(() => {
      const latestShape = editor.getShape(shapeId as never) as TLShape | undefined;
      if (!latestShape) return;
      const latestFields = shapeToDslFields(latestShape, editor);
      scheduleObjectSync(dslId, {
        title: latestFields.title,
        content: latestFields.content,
        position: {
          x: latestShape.x,
          y: latestShape.y,
          width: latestFields.width,
          height: latestFields.height,
          rotation: latestShape.rotation,
        },
      });
    }, 500);
  }, [scheduleObjectSync]);

  // ─── tldraw → DSL: new shape created by user → create DSL object ───
  // Strategy: let tldraw use its own generated shape id (do NOT rewrite it —
  // rewriting breaks the drag state machine). In afterCreate, create a DSL
  // object with a new obj_xxx id and record the mapping shape.id → dslId.
  const handleNewShape = useCallback(async (editor: Editor, shape: TLShape) => {
    if (isHydrating.current) return;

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
        type: objectTypeForContent(fields.content),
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
      const latestShape = editor.getShape(shape.id as never) as TLShape | undefined;
      if (latestShape) {
        const latestFields = shapeToDslFields(latestShape, editor);
        await updateObject(newDslId, {
          title: latestFields.title,
          content: latestFields.content,
          position: {
            x: latestShape.x,
            y: latestShape.y,
            width: latestFields.width,
            height: latestFields.height,
            rotation: latestShape.rotation,
          },
        });
      }
      scheduleFinalCreateSync(editor, shape.id, newDslId);
    } finally {
      pendingCreates.current.delete(newDslId);
      isApplyingExternalChange.current = false;
    }
  }, [addObject, updateObject, scheduleFinalCreateSync]);

  // ─── tldraw → DSL: sync shape changes (create/move/resize/text edit) ───
  const syncShapeToDsl = useCallback((editor: Editor, shape: TLShape) => {
    if (isHydrating.current || isApplyingExternalChange.current) return;
    const dslId = getDslIdForShape(shape);
    if (!dslId.startsWith("obj_")) {
      void handleNewShape(editor, shape);
      return;
    }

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
    const shapeChanged = fields.content.kind === "shape"
      && (dslObj.content.kind !== "shape"
        || dslObj.content.shape_type !== fields.content.shape_type
        || JSON.stringify(dslObj.content.props) !== JSON.stringify(fields.content.props));

    if (posChanged || sizeChanged || textChanged || imageChanged || shapeChanged) {
      scheduleObjectSync(dslId, {
        position: {
          x: shape.x,
          y: shape.y,
          width: fields.width,
          height: fields.height,
          rotation: shape.rotation,
        },
        ...((textChanged || imageChanged || shapeChanged) ? { content: fields.content, title: fields.title } : {}),
      });
    }
  }, [canvas, handleNewShape, scheduleObjectSync]);

  const syncImageShapesForAsset = useCallback((editor: Editor, assetId: string) => {
    const shapes = editor.getCurrentPageShapes().filter((shape) => {
      if (shape.type !== "image") return false;
      const props = asRecord(shape.props);
      return String(props.assetId ?? "") === assetId;
    });
    for (const shape of shapes) {
      syncShapeToDsl(editor, shape);
    }
  }, [syncShapeToDsl]);

  // ─── tldraw → DSL: shape deleted by user ───
  const handleDeletedShape = useCallback((shape: TLShape) => {
    if (isHydrating.current || isApplyingExternalChange.current) return;
    const idStr = String(shape.id);
    knownShapeIds.current.delete(idStr);
    const dslId = getDslIdForShape(shape);
    const timer = pendingSyncTimers.current.get(dslId);
    if (timer) clearTimeout(timer);
    pendingSyncTimers.current.delete(dslId);
    pendingSyncPatches.current.delete(dslId);
    lastSyncedAtRef.current.delete(dslId);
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
          const shape = objectToTldrawShape(obj, assetIdMap.get(obj.id));
          knownShapeIds.current.add(String(shape.id));
          return shape;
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

    // Asset uploads complete asynchronously after the image shape is created.
    // When src changes from the temporary empty value to /uploads/..., sync the
    // referencing shape so the image object is persisted in the DSL database.
    try {
      disposers.push(
        editor.sideEffects.registerAfterChangeHandler("asset" as never, (_prev: unknown, next: unknown) => {
          const id = next && typeof next === "object" && "id" in next ? String(next.id) : "";
          if (id) syncImageShapesForAsset(editor, id);
          return next as never;
        }) as () => void,
      );
    } catch (e) { console.warn("asset change handler failed", e); }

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
  }, [handleNewShape, syncShapeToDsl, syncImageShapesForAsset, handleDeletedShape, setSelectedObjectIds, getDslIdForShape]);

  return (
    <div className="relative h-full w-full">
      <div ref={captureRootRef} className="h-full w-full">
        <Tldraw
          assets={canvasAssetStore}
          onMount={(editor) => {
            editorRef.current = editor;
            hydrate(editor);
            setupListeners(editor);
          }}
        />
      </div>

      {screenshotCaptureMode && (
        <div
          className="absolute inset-0 z-30 cursor-crosshair bg-blue-500/5"
          onPointerDown={(event) => {
            if (captureBusy) return;
            const point = pointFromEvent(event);
            setCaptureError("");
            setCaptureStart(point);
            setCaptureRect({ x: point.x, y: point.y, width: 0, height: 0 });
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!captureStart || captureBusy) return;
            setCaptureRect(rectFromPoints(captureStart, pointFromEvent(event)));
          }}
          onPointerUp={(event) => {
            if (!captureStart || captureBusy) return;
            const nextRect = rectFromPoints(captureStart, pointFromEvent(event));
            setCaptureRect(nextRect);
            void captureRegion(nextRect);
            event.currentTarget.releasePointerCapture(event.pointerId);
          }}
        >
          <div className="absolute left-4 top-4 rounded-md border bg-background px-3 py-2 text-xs shadow-sm">
            <div className="font-medium">拖出参考截图区域</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">截图后右侧会显示预览。</div>
            {captureError && <div className="mt-1 text-[11px] text-red-600">{captureError}</div>}
            <button
              type="button"
              className="mt-2 rounded border px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={(event) => {
                event.stopPropagation();
                onScreenshotCaptureCancel?.();
              }}
            >
              取消
            </button>
          </div>
          {captureBusy && (
            <div className="absolute inset-0 flex items-center justify-center bg-background/20 text-xs font-medium text-blue-900">
              正在截取区域...
            </div>
          )}
          {captureRect && (
            <div
              className="pointer-events-none absolute border-2 border-blue-500 bg-blue-400/10 shadow-[0_0_0_9999px_rgba(15,23,42,0.08)]"
              style={{
                left: captureRect.x,
                top: captureRect.y,
                width: captureRect.width,
                height: captureRect.height,
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
