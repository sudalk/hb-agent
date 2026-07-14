"use client";

// Canvas workspace page — simplified layout.
//
// ┌──────────────────────────────────────────────────────────┐
// │ TopBar (title + object count)                            │
// ├────────────────────────────────────┬─────────────────────┤
// │                                    │ Right Panel         │
// │                                    │ ┌─────────────────┐ │
// │           Canvas (tldraw)          │ │ 当前选中: 2 个   │ │
// │                                    │ │ ┌─────────────┐ │ │
// │  选中 shape → 右侧自动识别         │ │ │ 写需求...   │ │ │
// │  写需求 → 选 Agent → 运行          │ │ └─────────────┘ │ │
// │  结果作为 shape 落画布              │ │ [Review ▼] [运行]│ │
// │                                    │ └─────────────────┘ │
// │                                    │ (理解/进度/结果区)  │
// └────────────────────────────────────┴─────────────────────┘

import { useEffect, useState, useCallback } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2 } from "lucide-react";
import { useCanvasStore } from "@/stores/canvasStore";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RightPanel } from "@/components/panel/RightPanel";
import { cn } from "@/lib/utils/cn";

// CanvasBoard uses tldraw which needs browser APIs. Dynamically import with ssr:false.
const CanvasBoard = dynamic(
  () => import("@/components/canvas/CanvasBoard").then((m) => m.CanvasBoard),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        加载画布...
      </div>
    ),
  },
);

type RightPanelMode = "collapsed" | "normal" | "workspace";
type ScreenshotReference = {
  dataUrl: string;
  bbox: { x: number; y: number; width: number; height: number };
  capturedAt: string;
};

export default function CanvasPage({ params }: { params: Promise<{ canvasId: string }> }) {
  const [canvasId, setCanvasId] = useState<string>("");
  const [ready, setReady] = useState(false);
  const [rightPanelMode, setRightPanelMode] = useState<RightPanelMode>("normal");
  const [screenshotCaptureMode, setScreenshotCaptureMode] = useState(false);
  const [screenshotReference, setScreenshotReference] = useState<ScreenshotReference | null>(null);

  useEffect(() => {
    params.then((p) => {
      setCanvasId(p.canvasId);
      setReady(true);
    });
  }, [params]);

  useEffect(() => {
    const saved = window.localStorage.getItem("hb:right-panel-mode");
    if (saved === "collapsed" || saved === "normal" || saved === "workspace") {
      setRightPanelMode(saved);
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem("hb:right-panel-mode", rightPanelMode);
  }, [rightPanelMode]);

  const loadCanvas = useCanvasStore((s) => s.loadCanvas);
  const loadAgents = useCanvasStore((s) => s.loadAgents);
  const createCanvas = useCanvasStore((s) => s.createCanvas);
  const addObject = useCanvasStore((s) => s.addObject);
  const canvas = useCanvasStore((s) => s.canvas);
  const router = useRouter();

  useEffect(() => {
    if (!canvasId) return;
    (async () => {
      // Check session first
      const meResp = await fetch("/api/auth/me");
      const meResult = await meResp.json();
      if (!meResult.ok || !meResult.data) {
        router.push("/login");
        return;
      }
      loadCanvas(canvasId);
      loadAgents();
    })();
  }, [canvasId, loadCanvas, loadAgents, router]);

  const handleNewCanvas = useCallback(async () => {
    const c = await createCanvas(`新画板 ${new Date().toLocaleDateString("zh-CN")}`);
    router.push(`/canvas/${c.id}`);
  }, [createCanvas, router]);

  const handleAddText = useCallback(async () => {
    await addObject({
      type: "rich_text",
      title: "新文档",
      content: {
        kind: "rich_text",
        markdown: "## 新文档\n\n在右侧面板里像文档编辑器一样写正文。",
        html: "<h2>新文档</h2><p>在右侧面板里像文档编辑器一样写正文。</p>",
        plain_text: "新文档\n\n在右侧面板里像文档编辑器一样写正文。",
      },
      position: {
        x: 200 + Math.random() * 200,
        y: 200 + Math.random() * 200,
        width: 520,
        height: 320,
      },
    });
  }, [addObject]);

  if (!ready || !canvasId) {
    return (
      <div className="flex h-screen items-center justify-center text-sm text-muted-foreground">
        加载中...
      </div>
    );
  }

  if (!canvas) {
    return (
      <div className="flex h-screen items-center justify-center text-sm text-muted-foreground">
        无画布数据
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col">
      {/* Top bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b bg-background px-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/dashboard")}
            className="text-xs text-muted-foreground hover:text-foreground"
            title="返回画板列表"
          >
            ‹ 画板列表
          </button>
          <span className="text-muted-foreground">/</span>
          <span className="text-sm font-semibold">Agent 协作画布</span>
          <Badge variant="secondary" className="text-[10px]">v0.3</Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" className="text-xs" onClick={handleAddText}>
            + 文档
          </Button>
          <Button size="sm" variant="outline" className="text-xs" onClick={handleNewCanvas}>
            + 新画板
          </Button>
          <div className="ml-2 flex items-center gap-2 text-xs text-muted-foreground">
            <span>{canvas.title}</span>
            <span>·</span>
            <span>{canvas.objects.length} 对象</span>
            <span>·</span>
            <span>{canvas.annotations.length} 批注</span>
          </div>
        </div>
      </header>

      {/* Main: canvas + right panel */}
      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1">
          <CanvasBoard
            canvasId={canvasId}
            screenshotCaptureMode={screenshotCaptureMode}
            onScreenshotReferenceCaptured={(reference) => {
              setScreenshotReference(reference);
              setScreenshotCaptureMode(false);
              setRightPanelMode((mode) => mode === "collapsed" ? "normal" : mode);
            }}
            onScreenshotCaptureCancel={() => setScreenshotCaptureMode(false)}
          />
        </main>

        <aside
          className={cn(
            "relative shrink-0 border-l bg-background transition-[width] duration-200 ease-out",
            rightPanelMode === "collapsed"
              ? "w-10"
              : rightPanelMode === "workspace"
                ? "w-[min(50vw,720px)] min-w-[420px]"
                : "w-96",
          )}
        >
          <div className="absolute -left-4 top-1/2 z-20 flex -translate-y-1/2 flex-col overflow-hidden rounded-full border bg-background shadow-sm">
            <button
              type="button"
              className="flex h-8 w-8 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title={rightPanelMode === "collapsed" ? "展开交互栏" : "收起交互栏"}
              onClick={() => setRightPanelMode(rightPanelMode === "collapsed" ? "normal" : "collapsed")}
            >
              {rightPanelMode === "collapsed" ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
            </button>
            {rightPanelMode !== "collapsed" && (
              <button
                type="button"
                className="flex h-8 w-8 items-center justify-center border-t text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                title={rightPanelMode === "workspace" ? "恢复普通交互栏" : "扩大交互栏"}
                onClick={() => setRightPanelMode(rightPanelMode === "workspace" ? "normal" : "workspace")}
              >
                {rightPanelMode === "workspace" ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
            )}
          </div>

          {rightPanelMode === "collapsed" ? (
            <div className="flex h-full items-center justify-center">
              <span className="[writing-mode:vertical-rl] text-[11px] text-muted-foreground">交互栏</span>
            </div>
          ) : (
            <RightPanel
              workspaceMode={rightPanelMode === "workspace"}
              screenshotReference={screenshotReference}
              screenshotCaptureMode={screenshotCaptureMode}
              onStartScreenshotCapture={() => {
                setScreenshotCaptureMode(true);
                setRightPanelMode((mode) => mode === "collapsed" ? "normal" : mode);
              }}
              onClearScreenshotReference={() => {
                setScreenshotReference(null);
                setScreenshotCaptureMode(false);
              }}
            />
          )}
        </aside>
      </div>
    </div>
  );
}
