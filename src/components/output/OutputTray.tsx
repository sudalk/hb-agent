"use client";

// OutputTray — right sidebar panel showing agent outputs.
//
// Outputs start as 'draft'. The user can:
//   - Preview the output
//   - Accept / Reject
//   - Insert into canvas (branch / replace / region)
//   - Relay to another agent

import { useState } from "react";
import { useCanvasStore } from "@/stores/canvasStore";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils/cn";
import type { Output, OutputStatus } from "@/lib/dsl/types";

const STATUS_VARIANT: Record<OutputStatus, "default" | "secondary" | "destructive" | "success" | "warning"> = {
  draft: "warning",
  accepted: "success",
  rejected: "destructive",
  inserted: "success",
  superseded: "secondary",
};

export function OutputTray() {
  const canvas = useCanvasStore((s) => s.canvas);
  const agents = useCanvasStore((s) => s.agents);
  const acceptOutput = useCanvasStore((s) => s.acceptOutput);
  const rejectOutput = useCanvasStore((s) => s.rejectOutput);
  const insertOutput = useCanvasStore((s) => s.insertOutput);
  const relayOutput = useCanvasStore((s) => s.relayOutput);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [relayAgentId, setRelayAgentId] = useState<string>("");

  const outputs = canvas?.outputs ?? [];
  const draftOutputs = outputs.filter((o) => o.status === "draft" || o.status === "accepted");

  return (
    <div className="flex h-full flex-col">
      <div className="border-b p-3">
        <h3 className="text-sm font-semibold">Output Tray</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Agent 产出在此沉淀，确认后再插入画布
        </p>
      </div>

      <ScrollArea className="flex-1 p-3">
        {draftOutputs.length === 0 && (
          <div className="rounded-md border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
            暂无 Output
          </div>
        )}

        {draftOutputs.map((output) => (
          <OutputCard
            key={output.id}
            output={output}
            agentName={agents.find((a) => a.id === output.source.agent_id)?.name ?? "Agent"}
            expanded={expandedId === output.id}
            onToggle={() => setExpandedId(expandedId === output.id ? null : output.id)}
            onAccept={() => acceptOutput(output.id)}
            onReject={() => rejectOutput(output.id)}
            onInsert={(strategy) => insertOutput(output.id, strategy)}
            onRelay={(agentId, text) => relayOutput(output.id, { agentId, text })}
            agents={agents}
            relayAgentId={relayAgentId}
            setRelayAgentId={setRelayAgentId}
          />
        ))}
      </ScrollArea>
    </div>
  );
}

interface OutputCardProps {
  output: Output;
  agentName: string;
  expanded: boolean;
  onToggle: () => void;
  onAccept: () => void;
  onReject: () => void;
  onInsert: (strategy: "branch" | "replace" | "region" | "new_region") => void;
  onRelay: (agentId: string, text?: string) => void;
  agents: { id: string; name: string }[];
  relayAgentId: string;
  setRelayAgentId: (id: string) => void;
}

function OutputCard(props: OutputCardProps) {
  const { output, agentName, expanded, onToggle, onAccept, onReject, onInsert, onRelay, agents, relayAgentId, setRelayAgentId } = props;
  const [relayText, setRelayText] = useState("");

  return (
    <Card className={cn("mb-2 overflow-hidden", expanded && "ring-2 ring-primary/30")}>
      <CardHeader className="cursor-pointer p-2 pb-1" onClick={onToggle}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1">
            <CardTitle className="line-clamp-1 text-xs">{output.title}</CardTitle>
            <div className="mt-0.5 text-[10px] text-muted-foreground">{agentName} · {output.type}</div>
          </div>
          <Badge variant={STATUS_VARIANT[output.status]}>{output.status}</Badge>
        </div>
      </CardHeader>

      {expanded && (
        <CardContent className="space-y-2 p-2 pt-0">
          {/* Summary */}
          <div className="rounded-md bg-muted px-2 py-1.5 text-xs">
            <div className="font-medium text-muted-foreground">摘要</div>
            <p className="mt-0.5 text-foreground">{output.content.summary}</p>
          </div>

          {/* Image preview for image_generation outputs */}
          {output.type === "image_generation" && (() => {
            const body = output.content.body as {
              prompt?: string;
              style_hint?: string;
              generated_images?: Array<{ url: string; revised_prompt?: string }>;
            };
            return body.generated_images && body.generated_images.length > 0 ? (
              <div className="space-y-1">
                <div className="text-[10px] font-medium text-muted-foreground">生成图片</div>
                <div className="grid grid-cols-1 gap-1">
                  {body.generated_images.map((img, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={i}
                      src={img.url}
                      alt={img.revised_prompt ?? body.prompt ?? `生成图片 ${i + 1}`}
                      className="w-full rounded-md border"
                    />
                  ))}
                </div>
                {body.prompt && (
                  <div className="rounded-md bg-amber-50 px-2 py-1 text-[10px] text-amber-900">
                    <span className="font-medium">Prompt: </span>{body.prompt}
                  </div>
                )}
                {body.style_hint && (
                  <div className="text-[10px] text-muted-foreground">风格: {body.style_hint}</div>
                )}
              </div>
            ) : (
              <div className="rounded-md border border-dashed px-2 py-3 text-center text-[10px] text-muted-foreground">
                图片生成中...
              </div>
            );
          })()}

          {/* Markdown preview (for non-image outputs) */}
          {output.type !== "image_generation" && (
            <div className="max-h-60 overflow-auto rounded-md border bg-white p-2">
              <pre className="whitespace-pre-wrap text-[10px] text-slate-700">
                {output.content.markdown.slice(0, 800)}
                {output.content.markdown.length > 800 ? "\n..." : ""}
              </pre>
            </div>
          )}

          {/* Source */}
          <div className="text-[10px] text-muted-foreground">
            <div>来源 Selection: {output.source.selection_id}</div>
            {output.source.annotation_id && <div>来源 Annotation: {output.source.annotation_id}</div>}
            <div>使用上下文: {output.source.context_ref_ids.length} 项</div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap gap-1 pt-1">
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onAccept}>
              接受
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onReject}>
              丢弃
            </Button>
            <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => onInsert("branch")}>
              插入画布 (分支)
            </Button>
          </div>

          {/* Relay */}
          <div className="border-t pt-2">
            <div className="text-[10px] font-medium text-muted-foreground">Agent 接力</div>
            <div className="mt-1 flex gap-1">
              <select
                value={relayAgentId}
                onChange={(e) => setRelayAgentId(e.target.value)}
                className="h-7 flex-1 rounded-md border border-input bg-transparent px-2 text-xs"
              >
                <option value="">选择 Agent...</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={!relayAgentId}
                onClick={() => {
                  onRelay(relayAgentId, relayText || undefined);
                  setRelayText("");
                }}
              >
                接力
              </Button>
            </div>
            <input
              type="text"
              placeholder="接力指令 (可选)"
              value={relayText}
              onChange={(e) => setRelayText(e.target.value)}
              className="mt-1 h-7 w-full rounded-md border border-input bg-transparent px-2 text-xs"
            />
          </div>
        </CardContent>
      )}
    </Card>
  );
}
