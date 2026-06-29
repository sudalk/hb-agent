"use client";

// ImageAnnotationEditor — modal overlay for annotating an image before editing.
//
// Layout: image (LEFT) + annotation text band (RIGHT, adjacent to image).
// Both are captured together as one PNG. Arrows go from each text label in the
// right band into the image at the clicked point.
//
// The modal is resizable: drag the bottom-right handle to resize.

import { useState, useRef, useCallback, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface Annotation {
  id: string;
  text: string;
  tipX?: number;
  tipY?: number;
}

interface Props {
  imageUrl: string;
  onConfirm: (annotatedImage: string, annotations: Annotation[]) => Promise<void>;
  onCancel: () => void;
}

export function ImageAnnotationEditor({ imageUrl, onConfirm, onCancel }: Props) {
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [draftText, setDraftText] = useState("");
  const [aimingFor, setAimingFor] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);

  // Modal size (resizable)
  const [size, setSize] = useState({ width: 1100, height: 680 });
  const resizing = useRef(false);
  const resizeStart = useRef({ x: 0, y: 0, w: 0, h: 0 });

  // Refs for arrow coordinate calculation
  const captureRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [, forceRender] = useState(0);

  const addAnnotation = () => {
    if (!draftText.trim()) return;
    const id = `ann-${Date.now()}`;
    setAnnotations((prev) => [...prev, { id, text: draftText.trim() }]);
    setDraftText("");
    setAimingFor(id);
  };

  const handleImageClick = useCallback((e: React.MouseEvent<HTMLImageElement>) => {
    if (!aimingFor) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setAnnotations((prev) =>
      prev.map((a) => (a.id === aimingFor ? { ...a, tipX: x, tipY: y } : a)),
    );
    setAimingFor(null);
  }, [aimingFor]);

  const removeAnnotation = (id: string) => {
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
  };

  const aimedCount = annotations.filter((a) => a.tipX !== undefined).length;

  const handleConfirm = async () => {
    if (annotations.length === 0 || aimedCount === 0) return;
    setCapturing(true);
    try {
      const html2canvas = (await import("html2canvas")).default;
      const node = captureRef.current;
      if (!node) return;
      const canvas = await html2canvas(node, {
        backgroundColor: null,
        scale: 1,
        useCORS: true,
        allowTaint: true,
      });
      const dataUrl = canvas.toDataURL("image/png");
      await onConfirm(dataUrl, annotations);
    } catch (e) {
      console.error("capture failed", e);
    } finally {
      setCapturing(false);
    }
  };

  // ─── Resizable modal ───
  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    resizing.current = true;
    resizeStart.current = {
      x: e.clientX,
      y: e.clientY,
      w: size.width,
      h: size.height,
    };
  }, [size]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!resizing.current) return;
      const dx = e.clientX - resizeStart.current.x;
      const dy = e.clientY - resizeStart.current.y;
      setSize({
        width: Math.max(600, Math.min(1600, resizeStart.current.w + dx)),
        height: Math.max(400, Math.min(1200, resizeStart.current.h + dy)),
      });
    };
    const onUp = () => { resizing.current = false; };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  // ─── Arrow coordinate calculation ───
  // Arrow start: left edge, vertical middle of the annotation card (in capture container coords)
  const getArrowStart = (id: string): { x: number; y: number } | null => {
    const card = cardRefs.current[id];
    const container = captureRef.current;
    if (!card || !container) return null;
    const cardRect = card.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    return {
      x: cardRect.left - containerRect.left,
      y: cardRect.top + cardRect.height / 2 - containerRect.top,
    };
  };
  // Arrow end: clicked point on the image (in capture container coords)
  const getArrowEnd = (a: Annotation): { x: number; y: number } | null => {
    const img = imageRef.current;
    const container = captureRef.current;
    if (!img || !container || a.tipX === undefined || a.tipY === undefined) return null;
    const imgRect = img.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    return {
      x: imgRect.left - containerRect.left + a.tipX * imgRect.width,
      y: imgRect.top - containerRect.top + a.tipY * imgRect.height,
    };
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-black/60 flex items-center justify-center p-4">
      <div
        className="bg-white rounded-lg shadow-xl overflow-hidden flex flex-col relative"
        style={{ width: size.width, height: size.height, maxWidth: "95vw", maxHeight: "95vh" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-3 border-b shrink-0">
          <div>
            <h3 className="text-sm font-semibold">✏️ 图片批注编辑</h3>
            <p className="text-[10px] text-muted-foreground">
              右侧写批注 → 点「指向部位」→ 点击图片要改的位置 → 确认生成
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onCancel} className="text-xs">
              取消
            </Button>
            <Button
              size="sm"
              onClick={handleConfirm}
              disabled={aimedCount === 0 || capturing}
              className="text-xs"
            >
              {capturing ? "截图中..." : `✅ 确认并生成 (${aimedCount}/${annotations.length})`}
            </Button>
          </div>
        </div>

        {/* Body: image (left) + annotation band (right) — all captured */}
        <div className="flex-1 overflow-auto bg-gray-100 p-3">
          <div ref={captureRef} className="flex bg-white relative inline-block">
            {/* LEFT: image */}
            <div className="relative shrink-0">
              <img
                ref={imageRef}
                src={imageUrl}
                alt="to annotate"
                crossOrigin="anonymous"
                onClick={handleImageClick}
                onLoad={() => forceRender((n) => n + 1)}
                className={`block max-w-full ${aimingFor ? "cursor-crosshair ring-2 ring-blue-500" : "cursor-default"}`}
                style={{ userSelect: "none", maxHeight: `${size.height - 160}px` }}
              />
              {aimingFor && (
                <div className="absolute top-2 left-1/2 -translate-x-1/2 bg-blue-500 text-white text-[10px] px-2 py-1 rounded shadow whitespace-nowrap z-10">
                  点击图片上要修改的部位
                </div>
              )}
            </div>

            {/* RIGHT: annotation text band (captured together with image) */}
            <div className="w-56 border-l bg-white p-2 flex flex-col gap-1 shrink-0">
              <p className="text-[10px] font-semibold text-muted-foreground shrink-0">批注</p>
              {annotations.length === 0 && (
                <p className="text-[10px] text-muted-foreground text-center mt-4">
                  先在下方输入批注<br />点 + 添加
                </p>
              )}
              {annotations.map((a, i) => (
                <div
                  key={a.id}
                  ref={(el) => { cardRefs.current[a.id] = el; }}
                  className={`rounded border p-1.5 text-[11px] ${
                    aimingFor === a.id ? "border-blue-400 bg-blue-50 animate-pulse"
                      : a.tipX !== undefined ? "border-red-300 bg-red-50"
                      : "border-amber-300 bg-amber-50"
                  }`}
                >
                  <div className="flex items-start gap-1">
                    <span className="font-medium text-red-600 shrink-0">{i + 1}.</span>
                    <span className="flex-1 break-words">{a.text}</span>
                    <button
                      onClick={() => removeAnnotation(a.id)}
                      className="text-red-400 hover:text-red-600 shrink-0 text-[10px]"
                    >✕</button>
                  </div>
                  {a.tipX === undefined && (
                    <button
                      onClick={() => setAimingFor(a.id)}
                      className="mt-1 text-[9px] text-blue-600 hover:underline"
                    >
                      📍 点这里指向部位
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* SVG arrows overlay — covers image + band */}
            <svg
              className="absolute inset-0 pointer-events-none"
              style={{ overflow: "visible", width: "100%", height: "100%" }}
            >
              <defs>
                <marker id="arrowhead" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
                  <polygon points="0 0, 10 4, 0 8" fill="#ef4444" />
                </marker>
              </defs>
              {annotations.filter((a) => a.tipX !== undefined).map((a) => {
                const start = getArrowStart(a.id);
                const end = getArrowEnd(a);
                if (!start || !end) return null;
                return (
                  <line
                    key={a.id}
                    x1={start.x}
                    y1={start.y}
                    x2={end.x}
                    y2={end.y}
                    stroke="#ef4444"
                    strokeWidth="2"
                    strokeDasharray="4 2"
                    markerEnd="url(#arrowhead)"
                  />
                );
              })}
            </svg>
          </div>

          {/* Add new annotation (outside capture) */}
          <div className="flex gap-1 mt-3">
            <Input
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") addAnnotation(); }}
              placeholder="输入批注内容，如：把背景改成暖色调"
              className="text-[11px] h-8"
            />
            <Button size="sm" onClick={addAnnotation} disabled={!draftText.trim()} className="text-[10px] h-8 px-2">
              ＋ 添加
            </Button>
          </div>
        </div>

        {/* Resize handle (bottom-right) */}
        <div
          onMouseDown={startResize}
          className="absolute bottom-0 right-0 w-5 h-5 cursor-se-resize bg-gray-200 hover:bg-gray-300 flex items-center justify-center"
          title="拖拽调整大小"
        >
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M9 1 L1 9 M9 5 L5 9" stroke="#666" strokeWidth="1.5" fill="none" />
          </svg>
        </div>
      </div>
    </div>
  );
}
