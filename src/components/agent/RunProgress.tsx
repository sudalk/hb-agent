"use client";

// RunProgress — shows the high-level progress of an AgentRun.
//
// PRD §8.4: Show high-level work log, not full thinking chain.
// Steps: 读取上下文 → 分析目标与约束 → 生成方案 → 结构化输出 → 完成

import { useEffect } from "react";
import { useCanvasStore } from "@/stores/canvasStore";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils/cn";
import type { RunProgressEntry } from "@/lib/dsl/types";

const STEP_ICONS: Record<string, string> = {
  pending: "⏳",
  running: "🔄",
  done: "✅",
  failed: "❌",
};

export function RunProgress({ runId }: { runId: string }) {
  const canvas = useCanvasStore((s) => s.canvas);
  const refreshRun = useCanvasStore((s) => s.refreshRun);
  const run = canvas?.agent_runs.find((r) => r.id === runId);

  // Poll for updates while the run is still doing backend work.
  // Backend active states: pending → planning → executing.
  // Once it reaches awaiting_plan_confirmation / awaiting_confirmation the
  // backend is done (waiting on the user), and succeeded/failed/cancelled are
  // terminal — in all those cases we can stop polling.
  useEffect(() => {
    if (!run) return;
    const isActive = run.status === "pending" || run.status === "planning" || run.status === "executing";
    if (!isActive) return;
    const interval = setInterval(() => {
      refreshRun(runId);
    }, 2000);
    return () => clearInterval(interval);
  }, [run, runId, refreshRun]);

  if (!run) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium">执行进度</span>
        <Badge
          variant={
            run.status === "succeeded" ? "success"
            : run.status === "failed" ? "destructive"
            : run.status === "cancelled" ? "secondary"
            : "default"
          }
        >
          {run.status}
        </Badge>
      </div>
      <div className="space-y-1">
        {run.progress.map((entry, i) => (
          <ProgressRow key={i} entry={entry} />
        ))}
      </div>
      {run.error && (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1 text-xs text-destructive">
          {run.error}
        </div>
      )}
    </div>
  );
}

function ProgressRow({ entry }: { entry: RunProgressEntry }) {
  return (
    <div className={cn(
      "flex items-center gap-2 rounded-md px-2 py-1 text-xs",
      entry.status === "running" && "bg-primary/10",
      entry.status === "done" && "text-muted-foreground",
      entry.status === "failed" && "bg-destructive/10 text-destructive",
    )}>
      <span>{STEP_ICONS[entry.status] ?? "•"}</span>
      <span className="flex-1">{entry.step}</span>
      {entry.note && <span className="text-[10px] text-muted-foreground">{entry.note}</span>}
    </div>
  );
}
