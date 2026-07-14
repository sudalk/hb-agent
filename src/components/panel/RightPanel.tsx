"use client";

// RightPanel — unified right sidebar for the canvas page.
//
// Sections:
//   1. Selection summary — "当前选中: N 个对象"
//   2. Mode selector — 文本 / 流程图 / 图片 (explicit, no keyword matching)
//   3. Prompt input — textarea + "生成" button
//   4. Live progress log — real-time step-by-step logs with timestamps
//   5. Result — success/failure with details
//   6. History — collapsible, click to see what the model did

import { useState, useEffect } from "react";
import { useCanvasStore } from "@/stores/canvasStore";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { GenerateMode } from "@/lib/agents/runner";
import { ImageAnnotationEditor } from "@/components/canvas/ImageAnnotationEditor";
import { RichTextObjectEditor } from "@/components/canvas/RichTextObjectEditor";
import type { CanvasObject } from "@/lib/dsl/types";
import { cn } from "@/lib/utils/cn";

function timeStr(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleTimeString("zh-CN", { hour12: false });
}

const MODES: { id: GenerateMode; label: string; icon: string; hint: string }[] = [
  { id: "text", label: "文本", icon: "📝", hint: "生成文字内容、文档、分析" },
  { id: "diagram", label: "流程图", icon: "📊", hint: "Mermaid 流程图/架构图/时序图" },
  { id: "image", label: "图片", icon: "🖼️", hint: "AI 生成图片（选中图片则编辑）" },
];

function DiagramAnnotationPanel({
  object,
  onCreateAnnotation,
}: {
  object: CanvasObject;
  onCreateAnnotation: (nodeLabel: string, instruction: string, mode?: GenerateMode) => Promise<void>;
}) {
  const [nodeId, setNodeId] = useState("");
  const [instruction, setInstruction] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const content = object.content.kind === "diagram" ? object.content : null;
  const nodes = content?.nodes ?? [];
  const edges = content?.edges ?? [];
  const selectedNode = nodes.find((node) => node.id === nodeId);
  const upstream = selectedNode
    ? edges
      .filter((edge) => edge.to === selectedNode.id)
      .map((edge) => nodes.find((node) => node.id === edge.from)?.label ?? edge.from)
    : [];
  const downstream = selectedNode
    ? edges
      .filter((edge) => edge.from === selectedNode.id)
      .map((edge) => nodes.find((node) => node.id === edge.to)?.label ?? edge.to)
    : [];

  if (!content) return null;

  const quickActions: Array<{ label: string; instruction: string; mode?: GenerateMode }> = [
    { label: "补异常分支", instruction: "给整个流程图补充必要的异常分支，保持原有主流程不变。", mode: "diagram" },
    { label: "简化流程", instruction: "简化整个流程图，合并冗余节点，让节点命名更短、更清楚。", mode: "diagram" },
    { label: "查逻辑漏洞", instruction: "检查这个流程图里的逻辑漏洞、缺失分支和前后不一致之处，并重画成更严谨的版本。", mode: "diagram" },
    { label: "转说明文档", instruction: "把这个流程图转成一段结构清晰的流程说明文档，包含主流程、异常分支和注意事项。", mode: "text" },
  ];

  const submit = async () => {
    if (!instruction.trim()) return;
    setSubmitting(true);
    try {
      await onCreateAnnotation(selectedNode?.label ?? "", instruction.trim(), "diagram");
      setInstruction("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border bg-blue-50/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-blue-900">流程图批注</div>
          <div className="text-[10px] text-blue-700/80">
            先整体优化，也可以展开节点逐个改。
          </div>
        </div>
        <Badge variant="secondary" className="text-[10px]">
          {nodes.length} 节点 · {edges.length} 连线
        </Badge>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {quickActions.map((action) => (
          <Button
            key={action.label}
            size="sm"
            variant="outline"
            className="h-8 bg-white text-xs"
            onClick={() => onCreateAnnotation("", action.instruction, action.mode)}
          >
            {action.label}
          </Button>
        ))}
      </div>

      <details className="group rounded-md border border-blue-100 bg-white/70 p-2">
        <summary className="cursor-pointer select-none text-xs font-medium text-blue-900">
          精准修改某个节点
        </summary>
        <div className="mt-2 space-y-2">
          {nodes.length > 0 ? (
            <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
              {nodes.slice(0, 80).map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => setNodeId(node.id)}
                  className={cn(
                    "w-full rounded border px-2 py-1.5 text-left text-[11px] transition-colors",
                    nodeId === node.id
                      ? "border-blue-400 bg-blue-100 text-blue-900"
                      : "border-blue-100 bg-white text-gray-700 hover:bg-blue-50",
                  )}
                >
                  {node.label}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[10px] text-muted-foreground">这个流程图还没有解析出节点，可直接用上方整体优化。</p>
          )}

          {selectedNode && (
            <div className="rounded border border-blue-100 bg-white p-2 text-[10px] text-blue-900">
              <div className="font-semibold">{selectedNode.label}</div>
              <div className="mt-1 text-blue-700/80">
                上游：{upstream.length > 0 ? upstream.join("、") : "无"} · 下游：{downstream.length > 0 ? downstream.join("、") : "无"}
              </div>
            </div>
          )}

          <Textarea
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder={selectedNode ? `比如：给「${selectedNode.label}」增加失败分支` : "先点一个节点，再写要怎么改"}
            className="min-h-[64px] resize-none bg-white text-xs"
          />
          <Button
            size="sm"
            className="w-full text-xs"
            onClick={submit}
            disabled={!selectedNode || !instruction.trim() || submitting}
          >
            {submitting ? "提交中..." : "批注节点并重生成"}
          </Button>
        </div>
      </details>
    </section>
  );
}

function ImageRunProgress({
  run,
}: {
  run: {
    status: string;
    created_at?: string;
    progress?: Array<{ step: string; status: string; note?: string }>;
  };
}) {
  const progressText = (run.progress ?? []).map((p) => `${p.step} ${p.note ?? ""}`).join(" ");
  const steps = [
    { label: "读取原图", match: /读取|原图|图片/ },
    { label: "理解批注", match: /Vision|读图|理解|批注/ },
    { label: "生成改图指令", match: /prompt|指令|提示词|Vision/ },
    { label: "调用图片模型", match: /gpt-image|图片模型|编辑|生成中/ },
    { label: "保存结果", match: /保存|Output|产物|生成完成/ },
    { label: "等待确认", match: /等待确认|awaiting/ },
  ];
  let currentIndex = 0;
  steps.forEach((step, index) => {
    if (step.match.test(progressText)) currentIndex = Math.max(currentIndex, index);
  });
  if (run.status === "awaiting_confirmation" || run.status === "succeeded") currentIndex = 5;
  const elapsed = run.created_at ? Math.floor((Date.now() - new Date(run.created_at).getTime()) / 1000) : 0;

  return (
    <div className="space-y-2 rounded border bg-purple-50/50 p-2">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold text-purple-900">图片生成进度</span>
        {elapsed > 0 && <span className="text-[10px] text-purple-700/80">{elapsed}s</span>}
      </div>
      <div className="grid grid-cols-3 gap-1">
        {steps.map((step, index) => {
          const done = index < currentIndex || run.status === "succeeded";
          const active = index === currentIndex && !done;
          return (
            <div
              key={step.label}
              className={cn(
                "rounded border px-1.5 py-1 text-center text-[10px]",
                done
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : active
                    ? "border-purple-300 bg-white text-purple-800 shadow-sm"
                    : "border-purple-100 bg-white/60 text-muted-foreground",
              )}
            >
              {done ? "✓ " : active ? "▶ " : "○ "}
              {step.label}
            </div>
          );
        })}
      </div>
      {elapsed > 20 && run.status !== "awaiting_confirmation" && run.status !== "succeeded" && (
        <p className="text-[10px] text-purple-700/80">
          图片模型通常会慢一些，进度还在轮询；超过 60 秒也先别重复点，避免排队生成多张。
        </p>
      )}
    </div>
  );
}

type WorkspaceTab = "generate" | "edit" | "result" | "history";

type ScreenshotReference = {
  dataUrl: string;
  bbox: { x: number; y: number; width: number; height: number };
  capturedAt: string;
};

export function RightPanel({
  workspaceMode = false,
  screenshotReference,
  screenshotCaptureMode = false,
  onStartScreenshotCapture,
  onClearScreenshotReference,
}: {
  workspaceMode?: boolean;
  screenshotReference?: ScreenshotReference | null;
  screenshotCaptureMode?: boolean;
  onStartScreenshotCapture?: () => void;
  onClearScreenshotReference?: () => void;
}) {
  const canvas = useCanvasStore((s) => s.canvas);
  const agents = useCanvasStore((s) => s.agents);
  const selectedObjectIds = useCanvasStore((s) => s.selectedObjectIds);
  const addAnnotation = useCanvasStore((s) => s.addAnnotation);
  const createRun = useCanvasStore((s) => s.createRun);
  const createScreenshotImageRun = useCanvasStore((s) => s.createScreenshotImageRun);
  const refreshRun = useCanvasStore((s) => s.refreshRun);
  const deleteRun = useCanvasStore((s) => s.deleteRun);
  const confirmInsertRun = useCanvasStore((s) => s.confirmInsertRun);
  const confirmPlanRun = useCanvasStore((s) => s.confirmPlanRun);
  const replanRun = useCanvasStore((s) => s.replanRun);
  const regenerateRun = useCanvasStore((s) => s.regenerateRun);
  const regenerateRunNoFeedback = useCanvasStore((s) => s.regenerateRunNoFeedback);
  const cancelRun = useCanvasStore((s) => s.cancelRun);
  const setActiveRunId = useCanvasStore((s) => s.setActiveRunId);
  const activeRunId = useCanvasStore((s) => s.activeRunId);

  const [text, setText] = useState("");
  const [agentId, setAgentId] = useState("");
  const [running, setRunning] = useState(false);
  const [mode, setMode] = useState<GenerateMode>("text");
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [inserting, setInserting] = useState(false);
  const [annotationEditor, setAnnotationEditor] = useState<{ imageUrl: string; runId: string } | null>(null);
  const [planFeedback, setPlanFeedback] = useState("");
  const [productFeedback, setProductFeedback] = useState("");
  const [showPlanFeedback, setShowPlanFeedback] = useState(false);
  const [showProductFeedback, setShowProductFeedback] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>("generate");
  const [executingPlanRunId, setExecutingPlanRunId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");

  // Auto-pick first agent
  useEffect(() => {
    if (!agentId && agents.length > 0) setAgentId(agents[0].id);
  }, [agents, agentId]);

  const selectedArr = [...selectedObjectIds];
  const activeRun = canvas?.agent_runs.find((r) => r.id === activeRunId);
  const selectedObjects = selectedArr
    .map((id) => canvas?.objects.find((o) => o.id === id))
    .filter(Boolean);
  const selectedTextContent = selectedObjects
    .map((obj) => {
      if (!obj) return "";
      if (obj.content.kind === "rich_text") return obj.content.plain_text || obj.content.markdown;
      if (obj.content.kind === "text") return obj.content.text;
      return "";
    })
    .filter(Boolean)
    .join("\n\n");
  const hasImage = selectedArr.some((id) => {
    const obj = canvas?.objects.find((o) => o.id === id);
    return obj?.content.kind === "image";
  });
  const hasTextLike = selectedObjects.some((obj) => obj?.content.kind === "text" || obj?.content.kind === "rich_text");
  const hasDiagram = selectedObjects.some((obj) => obj?.content.kind === "diagram");

  // Auto-switch to image mode when user selects an image (convenience)
  useEffect(() => {
    if (hasImage && mode === "text") {
      setMode("image");
    }
  }, [hasImage, mode]);

  // Poll run status while running (real-time logs) — covers all in-progress states
  useEffect(() => {
    if (!activeRunId || !activeRun) return;
    const inProgress = ["pending", "planning", "running", "executing", "reviewing"];
    if (!inProgress.includes(activeRun.status)) return;
    const t = setInterval(() => refreshRun(activeRunId), 1000);
    return () => clearInterval(t);
  }, [activeRunId, activeRun, refreshRun]);

  // Immediately fetch once when run transitions to a new phase
  useEffect(() => {
    if (!activeRunId || !activeRun) return;
    if (activeRun.status === "pending" || activeRun.status === "planning") {
      const t = setTimeout(() => refreshRun(activeRunId), 500);
      return () => clearTimeout(t);
    }
  }, [activeRunId, activeRun, refreshRun]);

  useEffect(() => {
    if (!executingPlanRunId) return;
    const t = setInterval(() => refreshRun(executingPlanRunId), 1000);
    return () => clearInterval(t);
  }, [executingPlanRunId, refreshRun]);

  useEffect(() => {
    setActionError("");
  }, [activeRunId]);

  const handleRun = async () => {
    if (!text.trim() || !agentId) return;
    setRunning(true);
    try {
      if (mode === "image" && screenshotReference) {
        const run = await createScreenshotImageRun({
          agentId,
          prompt: text.trim(),
          screenshotDataUrl: screenshotReference.dataUrl,
          bbox: screenshotReference.bbox,
        });
        setActiveRunId(run.id);
        if (run.status !== "failed") {
          setText("");
          onClearScreenshotReference?.();
        }
        if (workspaceMode) setWorkspaceTab("result");
        return;
      }
      const requestText = mode === "image" ? `图片任务：${text.trim()}` : text.trim();
      const target = selectedArr.length > 0
        ? { scope: "object" as const, ids: selectedArr }
        : { scope: "canvas" as const, ids: [] };
      const ann = await addAnnotation({
        target,
        text: requestText,
      });
      await createRun({ agentId, annotationId: ann.id, mode });
      if (workspaceMode) setWorkspaceTab("result");
      setText("");
    } catch (e) {
      console.error("run failed", e);
    } finally {
      setRunning(false);
    }
  };

  // History = all runs except the active one, sorted newest first
  const historyRuns = (canvas?.agent_runs ?? [])
    .filter((r) => r.id !== activeRunId)
    .slice()
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));

  // Find the annotation text for a run
  const runAnnotationText = (run: { annotation_id?: string | null }): string => {
    if (!run.annotation_id) return "(无批注)";
    const ann = canvas?.annotations.find((a) => a.id === run.annotation_id);
    return ann?.intent.text ?? "(批注已删除)";
  };

  // Find the selected image object (for annotation editor)
  const selectedImageObj = selectedArr.length === 1
    ? canvas?.objects.find((o) => o.id === selectedArr[0] && o.content.kind === "image")
    : undefined;
  const selectedImageUrl = selectedImageObj?.content.kind === "image" ? selectedImageObj.content.url : "";
  const selectedRichTextObj = selectedArr.length === 1
    ? canvas?.objects.find((o) => o.id === selectedArr[0] && o.content.kind === "rich_text")
    : undefined;
  const selectedDiagramObj = selectedArr.length === 1
    ? canvas?.objects.find((o) => o.id === selectedArr[0] && o.content.kind === "diagram")
    : undefined;
  const activeOutputBody = activeRun?.output_id
    ? canvas?.outputs.find((o) => o.id === activeRun.output_id)?.content.body as Record<string, unknown> | undefined
    : undefined;
  const activeAnnotationText = activeRun ? runAnnotationText(activeRun) : "";
  const activeRunIsImage = !!activeRun && (
    activeRun.plan?.mode === "image"
    || activeAnnotationText.includes("图片")
    || activeAnnotationText.includes("精修")
    || typeof activeOutputBody?.generated_image_url === "string"
  );
  const activeRunIsResult = !!activeRun && (
    activeRun.status === "awaiting_plan_confirmation"
    || activeRun.status === "awaiting_confirmation"
    || activeRun.status === "succeeded"
    || activeRun.status === "failed"
  );
  const showGenerateTab = !workspaceMode || workspaceTab === "generate";
  const showEditTab = !workspaceMode || workspaceTab === "edit";
  const showResultTab = !workspaceMode || workspaceTab === "result";
  const showHistoryTab = !workspaceMode || workspaceTab === "history";

  const focusGenerate = (nextMode: GenerateMode, prompt: string) => {
    setMode(nextMode);
    setText(prompt);
    if (workspaceMode) setWorkspaceTab("generate");
  };

  const articleIllustrationPrompt = (source: string) => [
    "为选中文章生成一张配图。",
    "请先提炼文章的核心意象、情绪和场景，再生成适合作为文章配图的横版图片。",
    "要求：画面有明确主体和空间层次；风格干净、有叙事感；不要出现正文段落；除非非常必要，不要在图片里放文字。",
    "",
    `文章内容：\n${source.slice(0, 2400)}`,
  ].join("\n");

  useEffect(() => {
    if (!workspaceMode) return;
    if (activeRunIsResult || activeRun) {
      setWorkspaceTab("result");
      return;
    }
    if (selectedRichTextObj || selectedDiagramObj || selectedImageObj) {
      setWorkspaceTab("edit");
      return;
    }
    setWorkspaceTab("generate");
  }, [workspaceMode, activeRun, activeRunIsResult, selectedRichTextObj, selectedDiagramObj, selectedImageObj]);

  return (
    <>
    <ScrollArea className="h-full">
      <div className="space-y-4 p-4">
        {workspaceMode && (
          <div className="sticky top-0 z-10 -mx-4 -mt-4 border-b bg-background/95 px-4 py-3 backdrop-blur">
            <div className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
              {([
                ["generate", "生成"],
                ["edit", "编辑"],
                ["result", "结果"],
                ["history", "历史"],
              ] as Array<[WorkspaceTab, string]>).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setWorkspaceTab(tab)}
                  className={cn(
                    "h-8 rounded-md text-xs font-medium transition-colors",
                    workspaceTab === tab ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ─── 1. Selection summary ─── */}
        {showGenerateTab && (
        <section className="rounded-lg border bg-muted/30 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">当前选中</span>
            <Badge variant="secondary" className="text-[10px]">
              {selectedArr.length} 个对象{hasImage ? "（含图片）" : ""}
            </Badge>
          </div>
          {selectedArr.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">
              没选中也行，AI 会从头生成。选中对象则作为上下文。
            </p>
          ) : (
            <ul className="mt-2 space-y-1">
              {selectedArr.slice(0, 5).map((id) => {
                const obj = canvas?.objects.find((o) => o.id === id);
                const icon = obj?.content.kind === "image"
                  ? "🖼️"
                  : obj?.content.kind === "rich_text"
                    ? "📄"
                    : obj?.content.kind === "diagram"
                      ? "📊"
                      : obj?.content.kind === "text"
                        ? "📝"
                        : "📦";
                return (
                  <li key={id} className="truncate text-xs">
                    {icon} {obj?.title ?? id}
                  </li>
                );
              })}
              {selectedArr.length > 5 && (
                <li className="text-[10px] text-muted-foreground">
                  ...还有 {selectedArr.length - 5} 个
                </li>
              )}
            </ul>
          )}
        </section>
        )}

        {showGenerateTab && selectedArr.length > 0 && (
          <section className="space-y-2 rounded-lg border bg-background p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground">快捷动作</span>
              <span className="text-[10px] text-muted-foreground">填好提示词后再生成</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {hasTextLike && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      focusGenerate("text", "总结选中内容，保留关键结论和待办。");
                    }}
                  >
                    总结
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      focusGenerate("text", "改写选中内容，让结构更清晰、表达更自然。");
                    }}
                  >
                    改写
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      focusGenerate("diagram", "把选中内容整理成流程图，补齐关键分支。");
                    }}
                  >
                    转流程图
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={!selectedTextContent}
                    onClick={() => {
                      focusGenerate("image", articleIllustrationPrompt(selectedTextContent));
                    }}
                  >
                    生成插图
                  </Button>
                </>
              )}
              {hasDiagram && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      focusGenerate("diagram", "给选中的流程图补充异常分支，并保持原有主流程不变。");
                    }}
                  >
                    补异常
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      focusGenerate("diagram", "简化选中的流程图，减少冗余节点，让节点命名更短。");
                    }}
                  >
                    简化图
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      focusGenerate("text", "把选中的流程图转成一段清晰的流程说明。");
                    }}
                  >
                    转说明
                  </Button>
                </>
              )}
              {hasImage && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs"
                  onClick={() => {
                    focusGenerate("image", "基于选中图片做局部精修，保持主体一致。");
                  }}
                >
                  图片精修
                </Button>
              )}
            </div>
          </section>
        )}

        {showEditTab && selectedRichTextObj && (
          <RichTextObjectEditor
            object={selectedRichTextObj}
            onAskAi={(nextMode, prompt) => {
              focusGenerate(nextMode, prompt);
            }}
          />
        )}

        {showEditTab && selectedDiagramObj && (
          <DiagramAnnotationPanel
            object={selectedDiagramObj}
            onCreateAnnotation={async (nodeLabel, instruction, nextMode = "diagram") => {
              const ann = await addAnnotation({
                target: { scope: "object", ids: [selectedDiagramObj.id] },
                text: nodeLabel
                  ? `流程图节点「${nodeLabel}」：${instruction}`
                  : `流程图整体：${instruction}`,
                intentType: "task",
              });
              setMode(nextMode);
              if (agentId) {
                await createRun({ agentId, annotationId: ann.id, mode: nextMode });
                if (workspaceMode) setWorkspaceTab("result");
              }
            }}
          />
        )}

        {showEditTab && selectedImageObj && selectedImageUrl && (
          <section className="space-y-2 rounded-lg border bg-purple-50/50 p-3">
            <div>
              <div className="text-xs font-semibold text-purple-900">图片精修</div>
              <div className="text-[10px] text-purple-700/80">批注后会显示读取、理解、生成、保存的进度。</div>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAnnotationEditor({ imageUrl: selectedImageUrl, runId: activeRunId ?? "" })}
              className="w-full bg-white text-xs"
            >
              批注图片精修
            </Button>
          </section>
        )}

        {workspaceMode && showEditTab && !selectedRichTextObj && !selectedDiagramObj && !selectedImageObj && (
          <section className="rounded-lg border bg-muted/30 p-4 text-xs text-muted-foreground">
            选中文档、流程图或图片后，这里会切到对应的编辑工具。
          </section>
        )}

        {/* ─── 2. Mode selector ─── */}
        {showGenerateTab && (
        <section className="space-y-2">
          <label className="text-xs font-semibold text-muted-foreground">生成模式</label>
          <div className="grid grid-cols-3 gap-1.5">
            {MODES.map((m) => (
              <button
                key={m.id}
                onClick={() => setMode(m.id)}
                className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors ${
                  mode === m.id
                    ? "border-blue-500 bg-blue-50 text-blue-700"
                    : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                }`}
              >
                <span className="mr-1">{m.icon}</span>
                {m.label}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-muted-foreground">
            {mode === "image" && screenshotReference
              ? "使用画布截图作为参考，不走 Planner，直接生成图片。"
              : MODES.find((m) => m.id === mode)?.hint}
          </p>
        </section>
        )}

        {showGenerateTab && mode === "image" && (
          <section className="space-y-2 rounded-lg border bg-blue-50/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-blue-900">参考截图</div>
                <div className="text-[10px] text-blue-700/80">
                  框选画布区域，配合下方提示词生成图片。
                </div>
              </div>
              <Badge variant="secondary" className="text-[10px]">
                {screenshotReference ? "已截图" : screenshotCaptureMode ? "框选中" : "可选"}
              </Badge>
            </div>

            {screenshotReference && (
              <div className="overflow-hidden rounded-md border bg-white">
                <img
                  src={screenshotReference.dataUrl}
                  alt="画布参考截图"
                  className="max-h-32 w-full object-contain"
                />
                <div className="border-t px-2 py-1 text-[10px] text-muted-foreground">
                  {Math.round(screenshotReference.bbox.width)} x {Math.round(screenshotReference.bbox.height)}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <Button
                size="sm"
                variant={screenshotCaptureMode ? "secondary" : "outline"}
                className="h-8 bg-white text-xs"
                onClick={onStartScreenshotCapture}
                disabled={running}
              >
                {screenshotReference ? "重新截图" : screenshotCaptureMode ? "正在框选" : "框选参考区域"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 text-xs"
                onClick={onClearScreenshotReference}
                disabled={!screenshotReference && !screenshotCaptureMode}
              >
                清除截图
              </Button>
            </div>
          </section>
        )}

        {/* ─── 3. Prompt input ─── */}
        {showGenerateTab && (
        <section className="space-y-2">
          <label className="text-xs font-semibold text-muted-foreground">描述你想要的</label>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              mode === "diagram"
                ? "比如：电商下单流程图，含支付成功/失败分支"
                : mode === "image"
                  ? screenshotReference
                    ? "比如：把这个草图变成水彩风格小镇海报"
                    : hasImage
                    ? "比如：改成暖色调，加金色光晕"
                    : "比如：一只可爱的橘猫，水彩风格"
                : "比如：写一段需求分析，包含用户故事和验收标准"
            }
            className="min-h-[80px] resize-none text-sm"
          />
          <Button
            size="sm"
            onClick={handleRun}
            disabled={!text.trim() || !agentId || running}
            className="w-full text-xs"
          >
            {running
              ? screenshotReference ? "截图生图中..." : "提交中..."
              : screenshotReference && mode === "image"
                ? "根据截图生成图片"
                : `✨ 生成${mode === "diagram" ? "流程图" : mode === "image" ? "图片" : "文本"}`}
          </Button>
        </section>
        )}

        {/* ─── 4. Active run: goal + trace + preview + confirm ─── */}
        {showResultTab && activeRun && activeRun.status !== "failed" && (
          <section className="space-y-3 rounded-lg border p-3 bg-card">
            {/* Goal header */}
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">
                  {activeRun.status === "planning" || activeRun.status === "running" || activeRun.status === "pending"
                    ? "▶ 执行中"
                    : activeRun.status === "awaiting_plan_confirmation"
                      ? "🧭 计划待确认"
                      : activeRun.status === "executing" || activeRun.status === "reviewing"
                        ? "⚡ 生成中"
                        : activeRun.status === "awaiting_confirmation"
                          ? "⏳ 等待确认"
                          : "✅ 已完成"}
                </span>
                {["pending", "planning", "running", "executing", "reviewing"].includes(activeRun.status) && (
                  <span className="text-yellow-500 animate-pulse text-xs">●</span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                🎯 {runAnnotationText(activeRun)}
              </p>
            </div>

            {actionError && (
              <div className="rounded border border-red-200 bg-red-50 p-2 text-[10px] text-red-700">
                {actionError}
              </div>
            )}

            {activeRunIsImage && (
              <ImageRunProgress run={activeRun} />
            )}

            {/* Step trace (black terminal) */}
            {activeRun.progress && activeRun.progress.length > 0 && (
              <div className="rounded border bg-black p-2 font-mono text-[10px] space-y-0.5 max-h-40 overflow-y-auto">
                {activeRun.progress.map((p, i) => (
                  <div key={i} className="flex gap-2">
                    <span className="text-gray-500 shrink-0">{timeStr(p.started_at)}</span>
                    <span
                      className={
                        p.status === "done"
                          ? "text-green-400"
                          : p.status === "running"
                            ? "text-yellow-400"
                            : p.status === "failed"
                              ? "text-red-400"
                              : "text-gray-500"
                      }
                    >
                      {p.status === "done" ? "✓" : p.status === "running" ? "▶" : p.status === "failed" ? "✗" : "○"}
                    </span>
                    <span className="text-gray-300">{p.step}</span>
                    {p.note && (
                      <span className="text-gray-500 truncate">— {p.note}</span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Plan preview when awaiting plan confirmation */}
            {activeRun.status === "awaiting_plan_confirmation" && activeRun.plan && (
              <div className="space-y-2">
                <p className="text-[10px] font-semibold text-muted-foreground">🧭 执行计划</p>
                <div className="rounded border bg-blue-50/50 p-2 space-y-1">
                  <p className="text-[11px] font-medium">{activeRun.plan.goal}</p>
                  <p className="text-[10px] text-muted-foreground">
                    模式: {activeRun.plan.mode === "diagram" ? "📊 流程图" : activeRun.plan.mode === "image" ? "🖼️ 图片" : "📝 文本"}
                  </p>
                </div>
                {activeRun.plan.steps.length > 0 && (
                  <div className="space-y-1">
                    {activeRun.plan.steps.map((s, i) => (
                      <div key={i} className="rounded border bg-muted/30 p-1.5 text-[10px]">
                        <span className="font-medium">{i + 1}. {s.action}</span>
                        {s.detail && <p className="text-muted-foreground mt-0.5">{s.detail}</p>}
                      </div>
                    ))}
                  </div>
                )}
                {activeRun.plan.notes && (
                  <p className="text-[10px] text-muted-foreground italic">{activeRun.plan.notes}</p>
                )}

                {/* Feedback input (collapsible) */}
                {showPlanFeedback && (
                  <Textarea
                    value={planFeedback}
                    onChange={(e) => setPlanFeedback(e.target.value)}
                    placeholder="写下你的修改意见，如：太复杂了，简化一下 / 加一个支付环节 / 换成时序图"
                    className="text-[11px] min-h-[60px] resize-none"
                  />
                )}

                {/* Action buttons */}
                <div className="flex gap-2 pt-1">
                  <Button
                    size="sm"
                    onClick={async () => {
                      setActionError("");
                      setExecutingPlanRunId(activeRun.id);
                      try {
                        await confirmPlanRun(activeRun.id);
                      } catch (e) {
                        const message = e instanceof Error ? e.message : String(e);
                        setActionError(message);
                        console.error("execute plan failed", e);
                      } finally {
                        setExecutingPlanRunId(null);
                      }
                    }}
                    disabled={executingPlanRunId === activeRun.id}
                    className="flex-1 text-xs"
                  >
                    {executingPlanRunId === activeRun.id ? "执行中..." : "按计划执行"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (showPlanFeedback && planFeedback.trim()) {
                        replanRun(activeRun.id, planFeedback);
                        setPlanFeedback("");
                        setShowPlanFeedback(false);
                      } else {
                        setShowPlanFeedback(true);
                      }
                    }}
                    className="text-xs"
                  >
                    {showPlanFeedback ? "🔄 带反馈重新规划" : "✏️ 写反馈重新规划"}
                  </Button>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (confirm("取消这个任务？")) {
                      cancelRun(activeRun.id);
                      setActiveRunId(null);
                    }
                  }}
                  className="w-full text-[10px] text-muted-foreground hover:text-red-600"
                >
                  ✕ 取消任务
                </Button>
              </div>
            )}

            {/* Intermediate result preview when awaiting confirmation */}
            {activeRun.status === "awaiting_confirmation" && activeRun.output_id && (() => {
              const output = canvas?.outputs.find((o) => o.id === activeRun.output_id);
              if (!output) return null;
              const body = output.content.body as Record<string, unknown>;
              return (
                <div className="space-y-2">
                  <p className="text-[10px] font-semibold text-muted-foreground">📦 中间产物预览</p>
                  {/* Mermaid preview */}
                  {typeof body.mermaid_code === "string" && (
                    <pre className="rounded border bg-muted/50 p-2 text-[10px] font-mono whitespace-pre-wrap max-h-32 overflow-y-auto">
                      {body.mermaid_code}
                    </pre>
                  )}
                  {/* Image preview */}
                  {typeof body.generated_image_url === "string" && (
                    <img
                      src={body.generated_image_url}
                      alt="preview"
                      className="rounded border max-h-40 w-auto mx-auto"
                    />
                  )}
                  {/* Text preview */}
                  {Array.isArray(body.shapes) && body.shapes.length > 0 && (
                    <div className="rounded border bg-muted/50 p-2 text-[10px] space-y-1 max-h-32 overflow-y-auto">
                      {(body.shapes as Array<{ text?: string }>).filter((s) => s.text).slice(0, 5).map((s, i) => (
                        <p key={i} className="text-gray-700">{s.text}</p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Reviewer verdict (if steps include reviewer) */}
            {activeRun.status === "awaiting_confirmation" && activeRun.steps && (() => {
              const revStep = [...activeRun.steps].reverse().find((s) => s.role === "reviewer");
              if (!revStep?.output) return null;
              const verdict = revStep.output as { passed?: boolean; score?: number; summary?: string; suggestions?: string[] };
              return (
                <div className={`rounded border p-2 text-[10px] ${verdict.passed ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200"}`}>
                  <p className="font-semibold">
                    {verdict.passed ? "✅ 审查通过" : "⚠️ 审查意见"} ({verdict.score ?? "-"}/10)
                  </p>
                  {verdict.summary && <p className="text-muted-foreground mt-0.5">{verdict.summary}</p>}
                  {verdict.suggestions && verdict.suggestions.length > 0 && (
                    <ul className="mt-1 space-y-0.5 list-disc list-inside text-muted-foreground">
                      {verdict.suggestions.slice(0, 3).map((s, i) => <li key={i}>{s}</li>)}
                    </ul>
                  )}
                </div>
              );
            })()}

            {/* Confirm buttons */}
            {activeRun.status === "awaiting_confirmation" && activeRun.output_id && (
              <div className="space-y-2">
                {/* Feedback input (collapsible) */}
                {showProductFeedback && (
                  <Textarea
                    value={productFeedback}
                    onChange={(e) => setProductFeedback(e.target.value)}
                    placeholder="写下你的修改意见，如：节点太多，简化 / 颜色不对，改成暖色调 / 加一个异常分支"
                    className="text-[11px] min-h-[60px] resize-none"
                  />
                )}

                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={async () => {
                      setInserting(true);
                      try {
                        await confirmInsertRun(activeRun.id, activeRun.output_id!);
                      } catch (e) {
                        console.error("insert failed", e);
                      } finally {
                        setInserting(false);
                      }
                    }}
                    disabled={inserting}
                    className="flex-1 text-xs"
                  >
                    {inserting ? "插入中..." : "📋 插入到画布"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (showProductFeedback && productFeedback.trim()) {
                        regenerateRun(activeRun.id, productFeedback);
                        setProductFeedback("");
                        setShowProductFeedback(false);
                      } else {
                        setShowProductFeedback(true);
                      }
                    }}
                    disabled={inserting}
                    className="text-xs"
                  >
                    {showProductFeedback ? "🔄 带反馈重做" : "✏️ 写反馈重做"}
                  </Button>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (confirm("取消这个任务？")) {
                      cancelRun(activeRun.id);
                      setActiveRunId(null);
                    }
                  }}
                  className="w-full text-[10px] text-muted-foreground hover:text-red-600"
                >
                  ✕ 取消任务
                </Button>
              </div>
            )}

            {/* Running hint */}
            {["pending", "planning", "running", "executing", "reviewing"].includes(activeRun.status) && (
              <p className="text-[10px] text-muted-foreground">
                {activeRunIsImage
                  ? "图片任务处理中：先生成改图指令，再调用图片模型。图生图通常 40-90 秒。"
                  : "gpt-5.5 思考中，通常 10-40 秒..."}
              </p>
            )}

            {/* Succeeded result */}
            {activeRun.status === "succeeded" && (
              <div className="flex items-center justify-between rounded bg-emerald-50 px-2 py-1">
                <span className="text-[11px] text-emerald-700">✅ 已插入画布</span>
                {activeRun.output_id && (
                  <Badge variant="secondary" className="text-[10px]">完成</Badge>
                )}
              </div>
            )}
          </section>
        )}

        {/* ─── 4b. Failed run ─── */}
        {showResultTab && activeRun && activeRun.status === "failed" && (
          <section className="space-y-2 rounded-lg border border-red-300 bg-red-50 p-3">
            <span className="text-xs font-semibold text-red-700">❌ 生成失败</span>
            {activeRun.error && (
              <p className="text-[11px] text-red-600 break-all">{activeRun.error}</p>
            )}
            {activeRun.progress && activeRun.progress.length > 0 && (
              <div className="bg-black rounded p-2 font-mono text-[10px] space-y-0.5 max-h-32 overflow-y-auto">
                {activeRun.progress.map((p, i) => (
                  <div key={i} className="flex gap-2">
                    <span className="text-gray-500 shrink-0">{timeStr(p.started_at)}</span>
                    <span className={p.status === "done" ? "text-green-400" : p.status === "failed" ? "text-red-400" : "text-yellow-400"}>
                      {p.status === "done" ? "✓" : p.status === "failed" ? "✗" : "▶"}
                    </span>
                    <span className="text-gray-300">{p.step}</span>
                    {p.note && <span className="text-gray-500 truncate">— {p.note}</span>}
                  </div>
                ))}
              </div>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => regenerateRunNoFeedback(activeRun.id)}
              className="text-xs w-full"
            >
              🔄 重新生成
            </Button>
          </section>
        )}

        {workspaceMode && showResultTab && !activeRun && (
          <section className="rounded-lg border bg-muted/30 p-4 text-xs text-muted-foreground">
            暂无正在执行或待确认的任务。
          </section>
        )}

        {showHistoryTab && historyRuns.length > 0 && (
          <section className="space-y-1">
            <button
              onClick={() => setHistoryExpanded(!historyExpanded)}
              className="flex w-full items-center justify-between text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              <span>历史记录（{historyRuns.length}）</span>
              <span className="text-[10px]">{historyExpanded ? "▾ 收起" : "▸ 展开"}</span>
            </button>

            {historyExpanded && (
              <div className="space-y-1.5">
                {historyRuns.map((run) => {
                  const reqText = runAnnotationText(run);
                  const statusIcon =
                    run.status === "succeeded" ? "✅" :
                    run.status === "failed" ? "❌" :
                    run.status === "awaiting_confirmation" ? "⏳" :
                    run.status === "running" ? "▶️" : "⏸️";
                  // Find output for preview
                  const output = run.output_id ? canvas?.outputs.find((o) => o.id === run.output_id) : null;
                  const outBody = output?.content.body as Record<string, unknown> | undefined;
                  const isDiagram = outBody && typeof outBody.mermaid_code === "string";
                  const isImage = outBody && typeof outBody.generated_image_url === "string";
                  const isText = outBody && Array.isArray(outBody.shapes) && outBody.shapes.length > 0;
                  const modeLabel = isDiagram ? "📊 流程图" : isImage ? "🖼️ 图片" : isText ? "📝 文本" : "📦";

                  return (
                    <div key={run.id} className="rounded border bg-muted/20">
                      <div className="flex items-start gap-2 p-2">
                        <button
                          onClick={() => setExpandedRunId(expandedRunId === run.id ? null : run.id)}
                          className="flex flex-1 items-start gap-2 text-left hover:bg-muted/40 min-w-0"
                        >
                          <span className="text-xs shrink-0">{statusIcon}</span>
                          <div className="flex-1 min-w-0">
                            <p className="text-[11px] line-clamp-1">{reqText}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {modeLabel} · {run.created_at ? timeStr(run.created_at) : ""}
                            </p>
                          </div>
                          <span className="text-[10px] text-muted-foreground shrink-0">
                            {expandedRunId === run.id ? "▾" : "▸"}
                          </span>
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm("删除这条记录？生成的对象也会一起删除。")) {
                              deleteRun(run.id);
                              if (expandedRunId === run.id) setExpandedRunId(null);
                            }
                          }}
                          className="text-[10px] text-red-400 hover:text-red-600 shrink-0 px-1"
                          title="删除"
                        >
                          ✕
                        </button>
                      </div>

                      {/* Expanded: show trace + preview */}
                      {expandedRunId === run.id && (
                        <div className="border-t space-y-2 p-2">
                          {/* Goal */}
                          <p className="text-[10px] text-muted-foreground">🎯 {reqText}</p>

                          {/* Step trace */}
                          <div className="bg-black rounded p-2 font-mono text-[10px] space-y-0.5 max-h-40 overflow-y-auto">
                            {run.progress?.map((p, i) => (
                              <div key={i} className="flex gap-2">
                                <span className="text-gray-500 shrink-0">{timeStr(p.started_at)}</span>
                                <span
                                  className={
                                    p.status === "done"
                                      ? "text-green-400"
                                      : p.status === "running"
                                        ? "text-yellow-400"
                                        : p.status === "failed"
                                          ? "text-red-400"
                                          : "text-gray-500"
                                  }
                                >
                                  {p.status === "done" ? "✓" : p.status === "running" ? "▶" : p.status === "failed" ? "✗" : "○"}
                                </span>
                                <span className="text-gray-300">{p.step}</span>
                                {p.note && (
                                  <span className="text-gray-500 truncate">— {p.note}</span>
                                )}
                              </div>
                            ))}
                          </div>

                          {/* Result preview */}
                          {outBody && (
                            <div className="space-y-1">
                              <p className="text-[10px] font-semibold text-muted-foreground">📦 产物</p>
                              {isDiagram && (
                                <pre className="rounded border bg-muted/50 p-1.5 text-[10px] font-mono whitespace-pre-wrap max-h-24 overflow-y-auto">
                                  {(outBody.mermaid_code as string).slice(0, 200)}
                                  {(outBody.mermaid_code as string).length > 200 ? "..." : ""}
                                </pre>
                              )}
                              {isImage && (
                                <img
                                  src={outBody.generated_image_url as string}
                                  alt="result"
                                  className="rounded border max-h-32 w-auto"
                                />
                              )}
                              {isText && (
                                <div className="rounded border bg-muted/50 p-1.5 text-[10px] space-y-0.5 max-h-24 overflow-y-auto">
                                  {(outBody.shapes as Array<{ text?: string }>).filter((s) => s.text).slice(0, 3).map((s, i) => (
                                    <p key={i} className="text-gray-700 line-clamp-1">{s.text}</p>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {run.error && (
                            <p className="text-[10px] text-red-600 break-all">{run.error}</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {workspaceMode && showHistoryTab && historyRuns.length === 0 && (
          <section className="rounded-lg border bg-muted/30 p-4 text-xs text-muted-foreground">
            暂无历史记录。
          </section>
        )}
      </div>
    </ScrollArea>

    {/* Image annotation editor modal */}
    {annotationEditor && (
      <ImageAnnotationEditor
        imageUrl={annotationEditor.imageUrl}
        onCancel={() => setAnnotationEditor(null)}
        onConfirm={async (annotatedImage, annotations) => {
          const editorState = annotationEditor;
          setAnnotationEditor(null);
          try {
            setRunning(true);
            // Create an annotation for tracking
            const ann = await addAnnotation({
              target: { scope: "object", ids: selectedArr },
              text: `精修: ${annotations.map((a) => a.text).join("; ")}`,
            });
            // Call the image-edit API directly — it creates a run + does vision + image edit
            // (does NOT trigger the 3-role executeAgentRun)
            const createResp = await fetch(`/api/agent-runs/image-edit`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                canvasId: canvas?.id,
                agentId,
                annotationId: ann.id,
                imageUrl: editorState.imageUrl,
                annotatedImage,
                annotations: annotations.map((a) => ({
                  text: a.text,
                  x: a.tipX,
                  y: a.tipY,
                })),
              }),
            });
            const createResult = await createResp.json();
            const newRunId = createResult?.data?.runId ?? createResult?.data?.id;
            if (!createResult.ok || !newRunId) {
              console.error("image edit create failed", createResult);
              return;
            }
            // Set as active run + refresh so polling kicks in BEFORE the slow
            // execute call. This is the whole point of the two-step split: the
            // user sees live progress while the execute request is in flight.
            setActiveRunId(newRunId);
            await refreshRun(newRunId);

            // Step 2: synchronously run vision + image edit. This request stays
            // open for ~45s; polling (started above) shows progress meanwhile.
            const execResp = await fetch(`/api/agent-runs/${newRunId}/execute-image-edit`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                imageUrl: editorState.imageUrl,
                annotatedImage,
                annotations: annotations.map((a) => ({
                  text: a.text,
                  x: a.tipX,
                  y: a.tipY,
                })),
              }),
            });
            const execResult = await execResp.json();
            if (!execResult.ok) {
              console.error("image edit execute failed", execResult);
            }
            // Final refresh — picks up the linked Output for the confirm UI.
            await refreshRun(newRunId);
          } catch (e) {
            console.error("image edit failed", e);
          } finally {
            setRunning(false);
          }
        }}
      />
    )}
    </>
  );
}
