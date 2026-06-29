"use client";

// AnnotationPanel — right sidebar panel for creating and managing annotations.
//
// Shows:
//   - Current selection summary
//   - Annotation input (text + intent type + persistent flag)
//   - List of annotations for the current selection
//   - Quick actions: run agent, set persistent, delete

import { useState } from "react";
import { useCanvasStore } from "@/stores/canvasStore";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { INTENT_LABELS } from "@/lib/annotations/detector";
import type { AnnotationIntentType } from "@/lib/dsl/types";
import { cn } from "@/lib/utils/cn";

const INTENT_COLORS: Record<AnnotationIntentType, string> = {
  goal: "bg-blue-100 text-blue-700 border-blue-300",
  constraint: "bg-red-100 text-red-700 border-red-300",
  idea: "bg-amber-100 text-amber-700 border-amber-300",
  task: "bg-emerald-100 text-emerald-700 border-emerald-300",
  question: "bg-violet-100 text-violet-700 border-violet-300",
  comment: "bg-slate-100 text-slate-700 border-slate-300",
};

export function AnnotationPanel() {
  const canvas = useCanvasStore((s) => s.canvas);
  const selectedObjectIds = useCanvasStore((s) => s.selectedObjectIds);
  const selectedRegionIds = useCanvasStore((s) => s.selectedRegionIds);
  const addAnnotation = useCanvasStore((s) => s.addAnnotation);
  const deleteAnnotation = useCanvasStore((s) => s.deleteAnnotation);
  const updateAnnotation = useCanvasStore((s) => s.updateAnnotation);

  const [text, setText] = useState("");
  const [persistent, setPersistent] = useState(false);
  const [intentType, setIntentType] = useState<AnnotationIntentType | "auto">("auto");

  const selectedObjArray = [...selectedObjectIds];
  const selectedRegArray = [...selectedRegionIds];

  // Get annotations for the current selection
  const relevantAnnotations = canvas?.annotations.filter((a) => {
    if (a.target.scope === "object" && a.target.ids.some((id) => selectedObjectIds.has(id))) return true;
    if (a.target.scope === "region" && a.target.ids.some((id) => selectedRegionIds.has(id))) return true;
    if (a.target.scope === "selection" && a.target.ids.some((id) => selectedObjectIds.has(id))) return true;
    return false;
  }) ?? [];

  const handleCreate = async () => {
    if (!text.trim() || (selectedObjArray.length === 0 && selectedRegArray.length === 0)) return;
    const target = selectedObjArray.length > 0
      ? { scope: "object" as const, ids: selectedObjArray }
      : { scope: "region" as const, ids: selectedRegArray };
    await addAnnotation({
      target,
      text: text.trim(),
      intentType: intentType === "auto" ? undefined : intentType,
      persistent,
    });
    setText("");
    setPersistent(false);
    setIntentType("auto");
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b p-3">
        <h3 className="text-sm font-semibold">批注 Annotation</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          选中对象后添加可执行批注
        </p>
      </div>

      <ScrollArea className="flex-1 p-3">
        {/* Selection summary */}
        <div className="mb-3 rounded-md bg-muted px-3 py-2 text-xs">
          <div className="font-medium text-muted-foreground">当前选区</div>
          <div className="mt-1 space-y-0.5">
            <div>对象: {selectedObjArray.length} 个</div>
            <div>区域: {selectedRegArray.length} 个</div>
          </div>
        </div>

        {/* Annotation input */}
        <div className="space-y-2">
          <Textarea
            placeholder="写下想法、约束或任务..."
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            className="text-sm"
          />
          <div className="flex items-center gap-2">
            <select
              value={intentType}
              onChange={(e) => setIntentType(e.target.value as AnnotationIntentType | "auto")}
              className="h-8 rounded-md border border-input bg-transparent px-2 text-xs"
            >
              <option value="auto">自动识别</option>
              {(Object.keys(INTENT_LABELS) as AnnotationIntentType[]).map((t) => (
                <option key={t} value={t}>{INTENT_LABELS[t]}</option>
              ))}
            </select>
            <label className="flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={persistent}
                onChange={(e) => setPersistent(e.target.checked)}
              />
              持久约束
            </label>
          </div>
          <Button
            size="sm"
            className="w-full"
            disabled={!text.trim() || (selectedObjArray.length === 0 && selectedRegArray.length === 0)}
            onClick={handleCreate}
          >
            添加批注
          </Button>
        </div>

        {/* Existing annotations */}
        <div className="mt-4 space-y-2">
          <div className="text-xs font-medium text-muted-foreground">
            相关批注 ({relevantAnnotations.length})
          </div>
          {relevantAnnotations.length === 0 && (
            <div className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
              暂无批注
            </div>
          )}
          {relevantAnnotations.map((ann) => (
            <Card key={ann.id} className="overflow-hidden">
              <CardHeader className="p-2 pb-1">
                <div className="flex items-center justify-between">
                  <span className={cn("rounded border px-1.5 py-0.5 text-[10px] font-medium", INTENT_COLORS[ann.intent.type])}>
                    {INTENT_LABELS[ann.intent.type]}
                  </span>
                  <div className="flex gap-1">
                    {ann.persistent && <span title="持久约束" className="text-xs">🔒</span>}
                    <button
                      onClick={() => updateAnnotation(ann.id, { persistent: !ann.persistent })}
                      className="text-xs text-muted-foreground hover:text-foreground"
                      title={ann.persistent ? "取消持久" : "设为持久"}
                    >
                      {ann.persistent ? "🔓" : "🔒"}
                    </button>
                    <button
                      onClick={() => deleteAnnotation(ann.id)}
                      className="text-xs text-muted-foreground hover:text-destructive"
                      title="删除"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-2 pt-0">
                <p className="text-xs text-foreground">{ann.intent.text}</p>
                <div className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground">
                  <Badge variant="outline" className="text-[10px]">{ann.status}</Badge>
                  {ann.intent.detected_by === "auto" && (
                    <span className="text-[10px] text-muted-foreground">
                      自动识别{(ann.intent.confidence ?? 0).toFixed(0)}%
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </ScrollArea>
    </div>
  );
}
