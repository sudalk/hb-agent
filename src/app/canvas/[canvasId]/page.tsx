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
import { useCanvasStore } from "@/stores/canvasStore";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RightPanel } from "@/components/panel/RightPanel";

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

export default function CanvasPage({ params }: { params: Promise<{ canvasId: string }> }) {
  const [canvasId, setCanvasId] = useState<string>("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    params.then((p) => {
      setCanvasId(p.canvasId);
      setReady(true);
    });
  }, [params]);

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
          <CanvasBoard canvasId={canvasId} />
        </main>

        <aside className="w-96 shrink-0 border-l bg-background">
          <RightPanel />
        </aside>
      </div>
    </div>
  );
}
