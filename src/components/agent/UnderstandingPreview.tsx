"use client";

// UnderstandingPreview — modal showing what the agent understood before execution.
//
// PRD §5.3: Agent must show its understanding before executing. The user can
// confirm, modify, or cancel.

import { useState, useEffect } from "react";
import { useCanvasStore } from "@/stores/canvasStore";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { AgentRun } from "@/lib/dsl/types";

export function UnderstandingPreview({ run }: { run: AgentRun }) {
  const confirmRun = useCanvasStore((s) => s.confirmRun);
  const cancelRun = useCanvasStore((s) => s.cancelRun);
  const setActiveRunId = useCanvasStore((s) => s.setActiveRunId);

  const [task, setTask] = useState(run.understanding?.task ?? "");
  const [goal, setGoal] = useState(run.understanding?.goal ?? "");
  const [constraints, setConstraints] = useState((run.understanding?.constraints ?? []).join("\n"));
  const [expectedOutput, setExpectedOutput] = useState((run.understanding?.expected_output ?? []).join("\n"));

  useEffect(() => {
    if (run.understanding) {
      setTask(run.understanding.task);
      setGoal(run.understanding.goal);
      setConstraints(run.understanding.constraints.join("\n"));
      setExpectedOutput(run.understanding.expected_output.join("\n"));
    }
  }, [run.understanding]);

  if (!run.understanding) {
    return (
      <Card>
        <CardContent className="p-4 text-sm text-muted-foreground">
          等待 Agent 生成理解...
        </CardContent>
      </Card>
    );
  }

  const handleConfirm = async () => {
    await confirmRun(run.id, {
      task,
      goal,
      constraints: constraints.split("\n").filter(Boolean),
      expected_output: expectedOutput.split("\n").filter(Boolean),
    });
  };

  const handleCancel = async () => {
    await cancelRun(run.id);
    setActiveRunId(null);
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm">Agent 理解确认</CardTitle>
          <Badge variant="secondary">{run.status}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Task */}
        <div>
          <label className="text-xs font-medium text-muted-foreground">任务</label>
          <Textarea value={task} onChange={(e) => setTask(e.target.value)} rows={2} className="mt-1 text-sm" />
        </div>

        {/* Goal */}
        <div>
          <label className="text-xs font-medium text-muted-foreground">目标</label>
          <Textarea value={goal} onChange={(e) => setGoal(e.target.value)} rows={2} className="mt-1 text-sm" />
        </div>

        {/* Constraints */}
        <div>
          <label className="text-xs font-medium text-muted-foreground">约束 (每行一条)</label>
          <Textarea value={constraints} onChange={(e) => setConstraints(e.target.value)} rows={3} className="mt-1 text-sm" />
        </div>

        {/* Used context */}
        <div>
          <label className="text-xs font-medium text-muted-foreground">使用上下文</label>
          <div className="mt-1 space-y-1">
            {run.understanding.used_context.map((c, i) => (
              <div key={i} className="flex items-center gap-2 text-xs">
                <Badge variant="outline" className="text-[10px]">{c.kind}</Badge>
                <span className="text-foreground">{c.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Expected output */}
        <div>
          <label className="text-xs font-medium text-muted-foreground">预期输出 (每行一条)</label>
          <Textarea value={expectedOutput} onChange={(e) => setExpectedOutput(e.target.value)} rows={3} className="mt-1 text-sm" />
        </div>

        {/* Actions */}
        <div className="flex gap-2 pt-2">
          <Button size="sm" onClick={handleConfirm} className="flex-1">
            确认执行
          </Button>
          <Button size="sm" variant="outline" onClick={handleCancel}>
            取消
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
