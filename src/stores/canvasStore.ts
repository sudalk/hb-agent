"use client";

// Canvas store — the single source of truth for canvas state on the client.
// Holds the full DSL tree and provides actions that call the API and update
// local state optimistically.

import { create } from "zustand";
import { api } from "@/lib/api/client";
import type {
  AgentProfile,
  AgentRun,
  Annotation,
  CanvasDSL,
  CanvasObject,
  Output,
  Region,
  Relation,
  SelectionSnapshot,
} from "@/lib/dsl/types";
import { nowIso } from "@/lib/utils/cn";

interface CanvasState {
  // ─── Data ───
  canvas: CanvasDSL | null;
  agents: AgentProfile[];
  loading: boolean;
  error: string | null;

  // ─── Selection (UI-level, not the snapshot) ───
  selectedObjectIds: Set<string>;
  selectedRegionIds: Set<string>;
  selectedAnnotationIds: Set<string>;
  pendingAnnotationText: string;

  // ─── Agent runs (tracked locally for live progress) ───
  activeRunId: string | null;

  // ─── Actions ───
  loadCanvas: (id: string) => Promise<void>;
  loadAgents: () => Promise<void>;
  createCanvas: (title: string) => Promise<CanvasDSL>;

  // Object actions
  addObject: (input: Omit<CanvasObject, "id" | "canvas_id" | "metadata" | "created_at" | "updated_at"> & { metadata?: Record<string, unknown>; id?: string }) => Promise<CanvasObject>;
  updateObject: (objectId: string, patch: { title?: string; content?: CanvasObject["content"]; position?: CanvasObject["position"]; style?: CanvasObject["style"] }) => Promise<void>;
  deleteObject: (objectId: string) => Promise<void>;

  // Region actions
  addRegion: (input: { title: string; position: Region["position"]; memberObjectIds?: string[] }) => Promise<Region>;
  deleteRegion: (regionId: string) => Promise<void>;

  // Relation actions
  addRelation: (input: { fromObjectId: string; toObjectId: string; type: Relation["type"]; label?: string }) => Promise<void>;
  deleteRelation: (relationId: string) => Promise<void>;

  // Annotation actions
  addAnnotation: (input: { target: Annotation["target"]; text: string; intentType?: Annotation["intent"]["type"]; persistent?: boolean }) => Promise<Annotation>;
  updateAnnotation: (annotationId: string, patch: { text?: string; intentType?: Annotation["intent"]["type"]; status?: Annotation["status"]; persistent?: boolean; target?: Annotation["target"] }) => Promise<void>;
  deleteAnnotation: (annotationId: string) => Promise<void>;

  // Selection (UI-level)
  toggleSelectObject: (id: string) => void;
  toggleSelectRegion: (id: string) => void;
  clearSelection: () => void;
  setSelectedObjectIds: (ids: Set<string>) => void;
  setPendingAnnotationText: (text: string) => void;

  // Agent run
  createRun: (input: { agentId: string; annotationId?: string; mode?: "text" | "diagram" | "image" }) => Promise<AgentRun>;
  createScreenshotImageRun: (input: {
    agentId: string;
    prompt: string;
    screenshotDataUrl: string;
    bbox?: { x: number; y: number; width: number; height: number };
  }) => Promise<AgentRun>;
  confirmRun: (runId: string, overrides?: { task?: string; goal?: string; constraints?: string[]; expected_output?: string[] }) => Promise<void>;
  cancelRun: (runId: string) => Promise<void>;
  refreshRun: (runId: string) => Promise<AgentRun>;
  deleteRun: (runId: string) => Promise<void>;
  confirmInsertRun: (runId: string, outputId: string) => Promise<void>;
  confirmPlanRun: (runId: string, planOverride?: unknown) => Promise<void>;
  replanRun: (runId: string, feedback: string) => Promise<void>;
  regenerateRun: (runId: string, feedback: string) => Promise<void>;
  regenerateRunNoFeedback: (runId: string) => Promise<AgentRun>;
  setActiveRunId: (id: string | null) => void;

  // Output
  acceptOutput: (outputId: string) => Promise<void>;
  rejectOutput: (outputId: string) => Promise<void>;
  insertOutput: (outputId: string, strategy?: "branch" | "replace" | "region" | "new_region", targetObjectId?: string) => Promise<void>;
  relayOutput: (outputId: string, input: { agentId: string; text?: string }) => Promise<void>;

  // Helpers
  getAnnotationsForTarget: (scope: Annotation["target"]["scope"], ids: string[]) => Annotation[];
}

export const useCanvasStore = create<CanvasState>((set, get) => ({
  canvas: null,
  agents: [],
  loading: false,
  error: null,

  selectedObjectIds: new Set(),
  selectedRegionIds: new Set(),
  selectedAnnotationIds: new Set(),
  pendingAnnotationText: "",

  activeRunId: null,

  async loadCanvas(id) {
    set({ loading: true, error: null });
    try {
      const canvas = await api.getCanvas(id);
      set({ canvas, loading: false });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : "Failed to load canvas" });
    }
  },

  async loadAgents() {
    try {
      const agents = await api.listAgents();
      set({ agents });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : "Failed to load agents" });
    }
  },

  async createCanvas(title) {
    const canvas = await api.createCanvas({ title });
    set({ canvas });
    return canvas;
  },

  async addObject(input) {
    const canvas = get().canvas;
    if (!canvas) throw new Error("No canvas loaded");
    const obj = await api.createObject(canvas.id, input);
    set((s) => ({
      canvas: s.canvas ? { ...s.canvas, objects: [...s.canvas.objects, obj] } : s.canvas,
    }));
    return obj;
  },

  async updateObject(objectId, patch) {
    const updated = await api.updateObject(objectId, patch);
    set((s) => ({
      canvas: s.canvas
        ? { ...s.canvas, objects: s.canvas.objects.map((o) => (o.id === objectId ? updated : o)) }
        : s.canvas,
    }));
  },

  async deleteObject(objectId) {
    await api.deleteObject(objectId);
    set((s) => ({
      canvas: s.canvas
        ? { ...s.canvas, objects: s.canvas.objects.filter((o) => o.id !== objectId) }
        : s.canvas,
    }));
  },

  async addRegion(input) {
    const canvas = get().canvas;
    if (!canvas) throw new Error("No canvas loaded");
    const region = await api.createRegion(canvas.id, input);
    set((s) => ({
      canvas: s.canvas ? { ...s.canvas, regions: [...s.canvas.regions, region] } : s.canvas,
    }));
    return region;
  },

  async deleteRegion(regionId) {
    await api.deleteRegion(regionId);
    set((s) => ({
      canvas: s.canvas
        ? { ...s.canvas, regions: s.canvas.regions.filter((r) => r.id !== regionId) }
        : s.canvas,
    }));
  },

  async addRelation(input) {
    const canvas = get().canvas;
    if (!canvas) throw new Error("No canvas loaded");
    const rel = await api.createRelation(canvas.id, input);
    set((s) => ({
      canvas: s.canvas ? { ...s.canvas, relations: [...s.canvas.relations, rel] } : s.canvas,
    }));
  },

  async deleteRelation(relationId) {
    await api.deleteRelation(relationId);
    set((s) => ({
      canvas: s.canvas
        ? { ...s.canvas, relations: s.canvas.relations.filter((r) => r.id !== relationId) }
        : s.canvas,
    }));
  },

  async addAnnotation(input) {
    const canvas = get().canvas;
    if (!canvas) throw new Error("No canvas loaded");
    const ann = await api.createAnnotation(canvas.id, input);
    set((s) => ({
      canvas: s.canvas ? { ...s.canvas, annotations: [ann, ...s.canvas.annotations] } : s.canvas,
    }));
    return ann;
  },

  async updateAnnotation(annotationId, patch) {
    const updated = await api.updateAnnotation(annotationId, patch);
    set((s) => ({
      canvas: s.canvas
        ? { ...s.canvas, annotations: s.canvas.annotations.map((a) => (a.id === annotationId ? updated : a)) }
        : s.canvas,
    }));
  },

  async deleteAnnotation(annotationId) {
    await api.deleteAnnotation(annotationId);
    set((s) => ({
      canvas: s.canvas
        ? { ...s.canvas, annotations: s.canvas.annotations.filter((a) => a.id !== annotationId) }
        : s.canvas,
    }));
  },

  toggleSelectObject(id) {
    set((s) => {
      const next = new Set(s.selectedObjectIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { selectedObjectIds: next };
    });
  },

  toggleSelectRegion(id) {
    set((s) => {
      const next = new Set(s.selectedRegionIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { selectedRegionIds: next };
    });
  },

  clearSelection() {
    set({ selectedObjectIds: new Set(), selectedRegionIds: new Set(), selectedAnnotationIds: new Set() });
  },

  setSelectedObjectIds(ids) {
    set({ selectedObjectIds: ids });
  },

  setPendingAnnotationText(text) {
    set({ pendingAnnotationText: text });
  },

  async createRun(input) {
    const canvas = get().canvas;
    if (!canvas) throw new Error("No canvas loaded");

    // Build a selection snapshot from current selection + the triggering annotation
    const annotationIds = new Set(get().selectedAnnotationIds);
    if (input.annotationId) annotationIds.add(input.annotationId);

    const selection = await api.createSelection(canvas.id, {
      objectIds: [...get().selectedObjectIds],
      regionIds: [...get().selectedRegionIds],
      annotationIds: [...annotationIds],
    });

    const run = await api.createAgentRun({
      canvasId: canvas.id,
      agentId: input.agentId,
      selectionId: selection.id,
      annotationId: input.annotationId,
      mode: input.mode,
    });

    set((s) => ({
      canvas: s.canvas ? { ...s.canvas, agent_runs: [run, ...s.canvas.agent_runs] } : s.canvas,
      activeRunId: run.id,
    }));
    return run;
  },

  async createScreenshotImageRun(input) {
    const canvas = get().canvas;
    if (!canvas) throw new Error("No canvas loaded");
    const run = await api.createScreenshotImageRun({
      canvasId: canvas.id,
      agentId: input.agentId,
      prompt: input.prompt,
      screenshotDataUrl: input.screenshotDataUrl,
      bbox: input.bbox,
    });
    const freshCanvas = await api.getCanvas(canvas.id);
    set({
      canvas: freshCanvas,
      activeRunId: run.id,
    });
    return run;
  },

  async confirmRun(runId, overrides) {
    const updated = await api.confirmAgentRun(runId, overrides);
    set((s) => ({
      canvas: s.canvas
        ? { ...s.canvas, agent_runs: s.canvas.agent_runs.map((r) => (r.id === runId ? updated : r)) }
        : s.canvas,
    }));
  },

  async cancelRun(runId) {
    const updated = await api.cancelAgentRun(runId);
    set((s) => ({
      canvas: s.canvas
        ? { ...s.canvas, agent_runs: s.canvas.agent_runs.map((r) => (r.id === runId ? updated : r)) }
        : s.canvas,
    }));
  },

  async deleteRun(runId) {
    await api.deleteAgentRun(runId);
    set((s) => {
      if (!s.canvas) return s;
      const run = s.canvas.agent_runs.find((r) => r.id === runId);
      const outputId = run?.output_id;
      const removedObjectIds = outputId
        ? s.canvas.objects
            .filter((o) => o.metadata?.source_output_id === outputId)
            .map((o) => o.id)
        : [];
      const objSet = new Set(removedObjectIds);
      return {
        canvas: {
          ...s.canvas,
          agent_runs: s.canvas.agent_runs.filter((r) => r.id !== runId),
          outputs: s.canvas.outputs.filter((o) => o.id !== outputId),
          objects: s.canvas.objects.filter((o) => !objSet.has(o.id)),
          relations: s.canvas.relations.filter(
            (r) => !objSet.has(r.from_object_id) && !objSet.has(r.to_object_id),
          ),
        },
        activeRunId: s.activeRunId === runId ? null : s.activeRunId,
      };
    });
  },

  async confirmInsertRun(runId, outputId) {
    // Call the insert API, then reload canvas + mark run as succeeded
    await api.insertOutput(outputId, { strategy: "branch" });
    // Update run status to succeeded locally (the server already inserted)
    set((s) => {
      if (!s.canvas) return s;
      return {
        canvas: {
          ...s.canvas,
          agent_runs: s.canvas.agent_runs.map((r) =>
            r.id === runId
              ? { ...r, status: "succeeded" as const, finished_at: new Date().toISOString() }
              : r,
          ),
        },
      };
    });
    // Reload full canvas to get the newly inserted objects
    const freshCanvas = await api.getCanvas(get().canvas!.id);
    set({ canvas: freshCanvas });
  },

  async confirmPlanRun(runId, planOverride) {
    // Call the execute-plan API to resume Generator + Reviewer
    const resp = await fetch(`/api/agent-runs/${runId}/execute-plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan: planOverride ?? undefined }),
    });
    const result = await resp.json().catch(() => null) as { ok?: boolean; error?: string } | null;
    if (!resp.ok || result?.ok === false) {
      throw new Error(result?.error ?? `Execute plan failed: ${resp.status}`);
    }
    // Immediately refresh to get the "executing" status
    await get().refreshRun(runId);
  },

  async regenerateRun(runId, feedback) {
    // Call the regenerate API with feedback (re-runs Generator + Reviewer in-place)
    await fetch(`/api/agent-runs/${runId}/regenerate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedback: feedback ?? "" }),
    });
    await get().refreshRun(runId);
  },

  async regenerateRunNoFeedback(runId) {
    // Old behavior: create a brand new run with same agent + annotation
    const canvas = get().canvas;
    if (!canvas) throw new Error("No canvas loaded");
    const oldRun = canvas.agent_runs.find((r) => r.id === runId);
    if (!oldRun) throw new Error("Run not found");
    return get().createRun({
      agentId: oldRun.agent_id,
      annotationId: oldRun.annotation_id ?? undefined,
    });
  },

  async replanRun(runId, feedback) {
    // Call the replan API with feedback (re-runs Planner in-place)
    await fetch(`/api/agent-runs/${runId}/replan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedback: feedback ?? "" }),
    });
    await get().refreshRun(runId);
  },

  async refreshRun(runId) {
    const updated = await api.getAgentRun(runId);
    const prev = get().canvas?.agent_runs.find((r) => r.id === runId);
    const wasRunning = prev && ["pending", "planning", "running", "executing", "reviewing"].includes(prev.status);
    const isDone = ["succeeded", "failed", "awaiting_confirmation", "awaiting_plan_confirmation"].includes(updated.status);

    set((s) => {
      if (!s.canvas) return s;
      const exists = s.canvas.agent_runs.find((r) => r.id === runId);
      const agent_runs = exists
        ? s.canvas.agent_runs.map((r) => (r.id === runId ? updated : r))
        : [updated, ...s.canvas.agent_runs];
      return { canvas: { ...s.canvas, agent_runs } };
    });

    // Reload the full canvas when the run reached a terminal/waiting state AND
    // either (a) it just transitioned from running, or (b) it's new to this
    // client (e.g. image-edit returned a finished run synchronously). In both
    // cases we need the fresh canvas to pick up the linked Output — without
    // this, the confirm UI can't find the output by output_id.
    if (isDone && (wasRunning || !prev) && get().canvas) {
      try {
        const freshCanvas = await api.getCanvas(get().canvas!.id);
        set({ canvas: freshCanvas });
      } catch (e) {
        console.error("reload canvas after run done failed", e);
      }
    }
    return updated;
  },

  setActiveRunId(id) {
    set({ activeRunId: id });
  },

  async acceptOutput(outputId) {
    const updated = await api.updateOutput(outputId, { status: "accepted" });
    set((s) => ({
      canvas: s.canvas
        ? { ...s.canvas, outputs: s.canvas.outputs.map((o) => (o.id === outputId ? updated : o)) }
        : s.canvas,
    }));
  },

  async rejectOutput(outputId) {
    const updated = await api.updateOutput(outputId, { status: "rejected" });
    set((s) => ({
      canvas: s.canvas
        ? { ...s.canvas, outputs: s.canvas.outputs.map((o) => (o.id === outputId ? updated : o)) }
        : s.canvas,
    }));
  },

  async insertOutput(outputId, strategy = "branch", targetObjectId) {
    await api.insertOutput(outputId, { strategy, targetObjectId });
    const canvasId = get().canvas?.id;
    if (!canvasId) return;
    const freshCanvas = await api.getCanvas(canvasId);
    set({ canvas: freshCanvas });
  },

  async relayOutput(outputId, input) {
    const result = await api.relayOutput(outputId, input);
    set((s) => {
      if (!s.canvas) return s;
      return {
        canvas: {
          ...s.canvas,
          annotations: [result.annotation, ...s.canvas.annotations],
        },
      };
    });
  },

  getAnnotationsForTarget(scope, ids) {
    const canvas = get().canvas;
    if (!canvas) return [];
    const idSet = new Set(ids);
    return canvas.annotations.filter((a) =>
      a.target.scope === scope && a.target.ids.some((id) => idSet.has(id)),
    );
  },
}));
