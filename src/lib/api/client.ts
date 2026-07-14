// Typed API client for the frontend.
// All fetch calls go through here so we have a single place to handle the
// response envelope, errors, and JSON parsing.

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
import type { OutputInsertStrategy } from "@/lib/dsl/constants";

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; details?: unknown } };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  let json: Envelope<T>;
  try {
    json = (await res.json()) as Envelope<T>;
  } catch {
    throw new Error(`HTTP ${res.status}: failed to parse response`);
  }
  if (!json.ok) {
    const err = new Error(json.error.message) as Error & { code?: string; details?: unknown };
    err.code = json.error.code;
    err.details = json.error.details;
    throw err;
  }
  return json.data;
}

// ────────────────────────────────────────────────────────────────
// Canvas
// ────────────────────────────────────────────────────────────────

export const api = {
  async listCanvases(): Promise<CanvasDSL[]> {
    return request<CanvasDSL[]>("/api/canvases");
  },
  async getCanvas(id: string): Promise<CanvasDSL> {
    return request<CanvasDSL>(`/api/canvases/${id}`);
  },
  async createCanvas(input: { title: string }): Promise<CanvasDSL> {
    return request<CanvasDSL>("/api/canvases", { method: "POST", body: JSON.stringify(input) });
  },
  async updateCanvas(id: string, patch: { title?: string }): Promise<CanvasDSL> {
    return request<CanvasDSL>(`/api/canvases/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
  },
  async deleteCanvas(id: string): Promise<void> {
    await request<{ id: string }>(`/api/canvases/${id}`, { method: "DELETE" });
  },

  // Objects
  async createObject(canvasId: string, input: Omit<CanvasObject, "id" | "canvas_id" | "metadata" | "created_at" | "updated_at"> & { metadata?: Record<string, unknown>; id?: string }): Promise<CanvasObject> {
    return request<CanvasObject>(`/api/canvases/${canvasId}/objects`, { method: "POST", body: JSON.stringify(input) });
  },
  async updateObject(objectId: string, patch: Partial<Pick<CanvasObject, "title" | "content" | "position" | "style">>): Promise<CanvasObject> {
    return request<CanvasObject>(`/api/objects/${objectId}`, { method: "PATCH", body: JSON.stringify(patch) });
  },
  async deleteObject(objectId: string): Promise<void> {
    await request<{ id: string }>(`/api/objects/${objectId}`, { method: "DELETE" });
  },

  // Regions
  async createRegion(canvasId: string, input: { title: string; position: Region["position"]; memberObjectIds?: string[]; style?: Region["style"] }): Promise<Region> {
    return request<Region>(`/api/canvases/${canvasId}/regions`, { method: "POST", body: JSON.stringify(input) });
  },
  async updateRegion(regionId: string, patch: { title?: string; position?: Region["position"]; style?: Region["style"]; memberObjectIds?: string[]; memberRegionIds?: string[] }): Promise<Region> {
    return request<Region>(`/api/regions/${regionId}`, { method: "PATCH", body: JSON.stringify(patch) });
  },
  async deleteRegion(regionId: string): Promise<void> {
    await request<{ id: string }>(`/api/regions/${regionId}`, { method: "DELETE" });
  },
  async addRegionMembers(regionId: string, members: { objectIds?: string[]; regionIds?: string[] }): Promise<Region> {
    return request<Region>(`/api/regions/${regionId}/members`, { method: "POST", body: JSON.stringify(members) });
  },
  async removeRegionMembers(regionId: string, members: { objectIds?: string[]; regionIds?: string[] }): Promise<Region> {
    return request<Region>(`/api/regions/${regionId}/members`, { method: "DELETE", body: JSON.stringify(members) });
  },

  // Relations
  async createRelation(canvasId: string, input: { fromObjectId: string; toObjectId: string; type: Relation["type"]; label?: string }): Promise<Relation> {
    return request<Relation>(`/api/canvases/${canvasId}/relations`, { method: "POST", body: JSON.stringify(input) });
  },
  async deleteRelation(relationId: string): Promise<void> {
    await request<{ id: string }>(`/api/relations/${relationId}`, { method: "DELETE" });
  },

  // Annotations
  async createAnnotation(canvasId: string, input: { target: Annotation["target"]; text: string; intentType?: Annotation["intent"]["type"]; persistent?: boolean }): Promise<Annotation> {
    return request<Annotation>(`/api/canvases/${canvasId}/annotations`, { method: "POST", body: JSON.stringify(input) });
  },
  async updateAnnotation(annotationId: string, patch: { text?: string; intentType?: Annotation["intent"]["type"]; status?: Annotation["status"]; persistent?: boolean; target?: Annotation["target"] }): Promise<Annotation> {
    return request<Annotation>(`/api/annotations/${annotationId}`, { method: "PATCH", body: JSON.stringify(patch) });
  },
  async deleteAnnotation(annotationId: string): Promise<void> {
    await request<{ id: string }>(`/api/annotations/${annotationId}`, { method: "DELETE" });
  },

  // Selection snapshots
  async createSelection(canvasId: string, input: { objectIds: string[]; regionIds?: string[]; annotationIds?: string[]; imageRegions?: SelectionSnapshot["image_regions"] }): Promise<SelectionSnapshot> {
    return request<SelectionSnapshot>(`/api/canvases/${canvasId}/selections`, { method: "POST", body: JSON.stringify(input) });
  },

  // Agents
  async listAgents(): Promise<AgentProfile[]> {
    return request<AgentProfile[]>("/api/agents");
  },

  // Agent runs
  async createAgentRun(input: { canvasId: string; agentId: string; selectionId: string; annotationId?: string; mode?: "text" | "diagram" | "image" }): Promise<AgentRun> {
    return request<AgentRun>("/api/agent-runs", { method: "POST", body: JSON.stringify(input) });
  },
  async createScreenshotImageRun(input: {
    canvasId: string;
    agentId: string;
    prompt: string;
    screenshotDataUrl: string;
    bbox?: { x: number; y: number; width: number; height: number };
  }): Promise<AgentRun> {
    return request<AgentRun>("/api/agent-runs/screenshot-image", { method: "POST", body: JSON.stringify(input) });
  },
  async getAgentRun(runId: string): Promise<AgentRun> {
    return request<AgentRun>(`/api/agent-runs/${runId}`);
  },
  async confirmAgentRun(runId: string, overrides?: { task?: string; goal?: string; constraints?: string[]; expected_output?: string[] }): Promise<AgentRun> {
    return request<AgentRun>(`/api/agent-runs/${runId}/confirm`, { method: "POST", body: JSON.stringify({ understandingOverrides: overrides }) });
  },
  async cancelAgentRun(runId: string): Promise<AgentRun> {
    return request<AgentRun>(`/api/agent-runs/${runId}/cancel`, { method: "POST" });
  },
  async deleteAgentRun(runId: string): Promise<void> {
    await request<void>(`/api/agent-runs/${runId}`, { method: "DELETE" });
  },
  async runAnnotation(annotationId: string, input: { agentId: string; autoConfirm?: boolean }): Promise<AgentRun> {
    return request<AgentRun>(`/api/annotations/${annotationId}/run`, { method: "POST", body: JSON.stringify(input) });
  },

  // Outputs
  async listOutputs(canvasId: string): Promise<Output[]> {
    return request<Output[]>(`/api/canvases/${canvasId}/outputs`);
  },
  async updateOutput(outputId: string, patch: { status?: Output["status"]; title?: string }): Promise<Output> {
    return request<Output>(`/api/outputs/${outputId}`, { method: "PATCH", body: JSON.stringify(patch) });
  },
  async insertOutput(outputId: string, input: { strategy?: OutputInsertStrategy; targetObjectId?: string; targetRegionId?: string }): Promise<{ object: CanvasObject | null; relations: string[]; output: Output }> {
    return request<{ object: CanvasObject | null; relations: string[]; output: Output }>(`/api/outputs/${outputId}/insert`, { method: "POST", body: JSON.stringify(input) });
  },
  async relayOutput(outputId: string, input: { agentId: string; text?: string }): Promise<{ annotation: Annotation; suggested_agent_id: string; next_step: string }> {
    return request<{ annotation: Annotation; suggested_agent_id: string; next_step: string }>(`/api/outputs/${outputId}/relay`, { method: "POST", body: JSON.stringify(input) });
  },

  // Upload
  async uploadImage(file: File): Promise<{ url: string; width: number; height: number; mime: string; size: number; filename: string }> {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/upload", { method: "POST", body: form });
    const json = (await res.json()) as Envelope<{ url: string; width: number; height: number; mime: string; size: number; filename: string }>;
    if (!json.ok) throw new Error(json.error.message);
    return json.data;
  },

  // Direct image generation (outside agent flow)
  async generateImage(input: { prompt: string; size?: "1024x1024" | "512x512" | "256x256"; n?: number; model?: string }): Promise<{ images: Array<{ url: string; remoteUrl?: string; revisedPrompt?: string; size: string }>; stub_mode: boolean }> {
    return request<{ images: Array<{ url: string; remoteUrl?: string; revisedPrompt?: string; size: string }>; stub_mode: boolean }>("/api/images/generate", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
};
