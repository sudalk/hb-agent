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
  onCreateAnnotation: (nodeLabel: string, instruction: string) => Promise<void>;
}) {
  const [nodeId, setNodeId] = useState("");
  const [instruction, setInstruction] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const content = object.content.kind === "diagram" ? object.content : null;
  const nodes = content?.nodes ?? [];
  const selectedNode = nodes.find((node) => node.id === nodeId);

  if (!content) return null;

  const submit = async () => {
    if (!instruction.trim()) return;
    setSubmitting(true);
    try {
      await onCreateAnnotation(selectedNode?.label ?? "", instruction.trim());
      setInstruction("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="space-y-2 rounded-lg border bg-blue-50/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-blue-900">流程图批注</div>
          <div className="text-[10px] text-blue-700/80">
            针对节点或整体提修改，AI 会带着 Mermaid 和上下游关系重做。
          </div>
        </div>
        <Badge variant="secondary" className="text-[10px]">
          {nodes.length} 节点 · {(content.edges ?? []).length} 连线
        </Badge>
      </div>

      {nodes.length > 0 && (
        <select
          value={nodeId}
          onChange={(e) => setNodeId(e.target.value)}
          className="h-8 w-full rounded-md border border-blue-200 bg-white px-2 text-xs"
        >
          <option value="">整体流程图</option>
          {nodes.slice(0, 80).map((node) => (
            <option key={node.id} value={node.id}>
              {node.label}
            </option>
          ))}
        </select>
      )}

      <Textarea
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        placeholder={selectedNode ? `比如：给「${selectedNode.label}」增加失败分支` : "比如：补充异常分支，简化节点命名"}
        className="min-h-[64px] resize-none bg-white text-xs"
      />
      <Button
        size="sm"
        className="w-full text-xs"
        onClick={submit}
        disabled={!instruction.trim() || submitting}
      >
        {submitting ? "提交中..." : "✏️ 批注并重生成流程图"}
      </Button>
    </section>
  );
}

export function RightPanel() {
  const canvas = useCanvasStore((s) => s.canvas);
  const agents = useCanvasStore((s) => s.agents);
  const selectedObjectIds = useCanvasStore((s) => s.selectedObjectIds);
  const addAnnotation = useCanvasStore((s) => s.addAnnotation);
  const createRun = useCanvasStore((s) => s.createRun);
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

  // Auto-pick first agent
  useEffect(() => {
    if (!agentId && agents.length > 0) setAgentId(agents[0].id);
  }, [agents, agentId]);

  const selectedArr = [...selectedObjectIds];
  const activeRun = canvas?.agent_runs.find((r) => r.id === activeRunId);
  const selectedObjects = selectedArr
    .map((id) => canvas?.objects.find((o) => o.id === id))
    .filter(Boolean);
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

  const handleRun = async () => {
    if (!text.trim() || !agentId) return;
    setRunning(true);
    try {
      const target = selectedArr.length > 0
        ? { scope: "object" as const, ids: selectedArr }
        : { scope: "canvas" as const, ids: [] };
      const ann = await addAnnotation({
        target,
        text: text.trim(),
      });
      await createRun({ agentId, annotationId: ann.id, mode });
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

  return (
    <>
    <ScrollArea className="h-full">
      <div className="space-y-4 p-4">
        {/* ─── 1. Selection summary ─── */}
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
          {/* Annotate image button — only when exactly one image is selected */}
          {selectedImageObj && selectedImageUrl && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAnnotationEditor({ imageUrl: selectedImageUrl, runId: activeRunId ?? "" })}
              className="mt-2 w-full text-xs"
            >
              ✏️ 批注图片精修
            </Button>
          )}
        </section>

        {selectedArr.length > 0 && (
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
                      setMode("text");
                      setText("总结选中内容，保留关键结论和待办。");
                    }}
                  >
                    总结
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      setMode("text");
                      setText("改写选中内容，让结构更清晰、表达更自然。");
                    }}
                  >
                    改写
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      setMode("diagram");
                      setText("把选中内容整理成流程图，补齐关键分支。");
                    }}
                  >
                    转流程图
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
                      setMode("diagram");
                      setText("给选中的流程图补充异常分支，并保持原有主流程不变。");
                    }}
                  >
                    补异常
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      setMode("diagram");
                      setText("简化选中的流程图，减少冗余节点，让节点命名更短。");
                    }}
                  >
                    简化图
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      setMode("text");
                      setText("把选中的流程图转成一段清晰的流程说明。");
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
                    setMode("image");
                    setText("基于选中图片做局部精修，保持主体一致。");
                  }}
                >
                  图片精修
                </Button>
              )}
            </div>
          </section>
        )}

        {selectedRichTextObj && (
          <RichTextObjectEditor
            object={selectedRichTextObj}
            onAskAi={(nextMode, prompt) => {
              setMode(nextMode);
              setText(prompt);
            }}
          />
        )}

        {selectedDiagramObj && (
          <DiagramAnnotationPanel
            object={selectedDiagramObj}
            onCreateAnnotation={async (nodeLabel, instruction) => {
              const ann = await addAnnotation({
                target: { scope: "object", ids: [selectedDiagramObj.id] },
                text: nodeLabel
                  ? `流程图节点「${nodeLabel}」：${instruction}`
                  : `流程图整体：${instruction}`,
                intentType: "task",
              });
              setMode("diagram");
              if (agentId) {
                await createRun({ agentId, annotationId: ann.id, mode: "diagram" });
              }
            }}
          />
        )}

        {/* ─── 2. Mode selector ─── */}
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
            {MODES.find((m) => m.id === mode)?.hint}
          </p>
        </section>

        {/* ─── 3. Prompt input ─── */}
        <section className="space-y-2">
          <label className="text-xs font-semibold text-muted-foreground">描述你想要的</label>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              mode === "diagram"
                ? "比如：电商下单流程图，含支付成功/失败分支"
                : mode === "image"
                  ? hasImage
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
            {running ? "提交中..." : `✨ 生成${mode === "diagram" ? "流程图" : mode === "image" ? "图片" : "文本"}`}
          </Button>
        </section>

        {/* ─── 4. Active run: goal + trace + preview + confirm ─── */}
        {activeRun && activeRun.status !== "failed" && (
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
                    onClick={() => confirmPlanRun(activeRun.id)}
                    className="flex-1 text-xs"
                  >
                    ✅ 按计划执行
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
              <p className="text-[10px] text-muted-foreground">gpt-5.5 思考中，通常 10-40 秒...</p>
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
        {activeRun && activeRun.status === "failed" && (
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
        {historyRuns.length > 0 && (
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
