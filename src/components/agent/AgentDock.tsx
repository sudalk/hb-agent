"use client";

// AgentDock — bottom dock for selecting a specialized agent and dispatching.
//
// Shows all available agent profiles. When the user has a selection + annotation,
// clicking an agent creates an AgentRun (which generates an understanding first).

import { useState } from "react";
import { useCanvasStore } from "@/stores/canvasStore";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";
import type { AgentProfile } from "@/lib/dsl/types";

const ROLE_COLORS: Record<string, string> = {
  product: "border-blue-300 bg-blue-50",
  architecture: "border-violet-300 bg-violet-50",
  review: "border-red-300 bg-red-50",
  design: "border-amber-300 bg-amber-50",
  writing: "border-emerald-300 bg-emerald-50",
  research: "border-slate-300 bg-slate-50",
};

const ROLE_ICONS: Record<string, string> = {
  product: "📋",
  architecture: "🏗️",
  review: "🔍",
  design: "🎨",
  writing: "✍️",
  research: "📚",
};

export function AgentDock() {
  const agents = useCanvasStore((s) => s.agents);
  const canvas = useCanvasStore((s) => s.canvas);
  const selectedObjectIds = useCanvasStore((s) => s.selectedObjectIds);
  const createRun = useCanvasStore((s) => s.createRun);
  const setActiveRunId = useCanvasStore((s) => s.setActiveRunId);
  const [dispatching, setDispatching] = useState(false);

  const hasSelection = selectedObjectIds.size > 0;

  const handleDispatch = async (agent: AgentProfile) => {
    if (!hasSelection || !canvas) return;
    setDispatching(true);
    try {
      const run = await createRun({ agentId: agent.id });
      setActiveRunId(run.id);
    } catch (err) {
      console.error("Failed to dispatch agent:", err);
    } finally {
      setDispatching(false);
    }
  };

  return (
    <div className="border-t bg-background/95 backdrop-blur">
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="text-xs font-semibold text-muted-foreground">专属 Agent</span>
        {hasSelection && (
          <Badge variant="success" className="text-[10px]">
            已选中 {selectedObjectIds.size} 个对象
          </Badge>
        )}
      </div>
      <div className="flex gap-2 overflow-x-auto px-3 pb-3">
        {agents.length === 0 && (
          <div className="py-2 text-xs text-muted-foreground">未加载 Agent 配置</div>
        )}
        {agents.map((agent) => (
          <Card
            key={agent.id}
            className={cn(
              "flex w-48 shrink-0 cursor-pointer flex-col gap-1 p-2 transition-all hover:shadow-md",
              ROLE_COLORS[agent.role] ?? "border-slate-200",
              !hasSelection && "cursor-not-allowed opacity-50",
              dispatching && "pointer-events-none",
            )}
            onClick={() => hasSelection && handleDispatch(agent)}
          >
            <div className="flex items-center gap-2">
              <span className="text-lg">{ROLE_ICONS[agent.role] ?? "🤖"}</span>
              <div className="flex-1">
                <div className="text-xs font-semibold">{agent.name}</div>
                <div className="text-[10px] text-muted-foreground">{agent.role}</div>
              </div>
            </div>
            <p className="line-clamp-2 text-[10px] text-muted-foreground">{agent.description}</p>
            <div className="flex flex-wrap gap-0.5">
              {agent.default_actions.slice(0, 3).map((action) => (
                <span key={action} className="rounded bg-white/60 px-1 py-0.5 text-[9px] text-slate-600">
                  {action}
                </span>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
