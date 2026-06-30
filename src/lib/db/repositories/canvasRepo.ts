// Canvas repository — load/save the full DSL tree.
//
// The canvas repo is the entry point for "give me everything I need to render
// a workspace". It eagerly loads all child entities so the client can hydrate
// its Zustand stores in one round trip.

import { prisma } from "@/lib/db/client";
import { createCanvas } from "@/lib/dsl/factory";
import { parseCanvasMetadata, serializeCanvasMetadata } from "@/lib/dsl/serializer";
import type { CanvasDSL, CanvasMetadata } from "@/lib/dsl/types";
import {
  parseAgentRun,
  parseAnnotation,
  parseObject,
  parseOutput,
  parseRegion,
  parseRelation,
  parseSelectionSnapshot,
} from "@/lib/dsl/serializer";
import { serializeAgentProfile, parseAgentProfile } from "@/lib/dsl/serializer";
import type { AgentProfile } from "@/lib/dsl/types";
import { BUILT_IN_AGENTS } from "@/lib/agents/profiles";

// ────────────────────────────────────────────────────────────────
// Canvas CRUD
// ────────────────────────────────────────────────────────────────

export async function createCanvasRecord(input: {
  title: string;
  ownerId?: string;
  metadata?: CanvasMetadata;
}): Promise<CanvasDSL> {
  const canvas = createCanvas(input);
  const row = await prisma.canvas.create({
    data: {
      id: canvas.id,
      title: canvas.title,
      ownerId: canvas.owner_id,
      version: canvas.version,
      metadata: serializeCanvasMetadata(canvas.metadata),
    },
  });
  return {
    ...canvas,
    id: row.id,
    version: row.version,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export async function listCanvases(ownerId?: string): Promise<CanvasDSL[]> {
  const rows = await prisma.canvas.findMany({
    where: ownerId ? { ownerId } : undefined,
    orderBy: { updatedAt: "desc" },
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    owner_id: r.ownerId,
    version: r.version,
    metadata: parseCanvasMetadata(r.metadata),
    objects: [],
    regions: [],
    relations: [],
    annotations: [],
    selections: [],
    outputs: [],
    agent_runs: [],
    created_at: r.createdAt.toISOString(),
    updated_at: r.updatedAt.toISOString(),
  }));
}

export async function getCanvasById(id: string): Promise<CanvasDSL | null> {
  const row = await prisma.canvas.findUnique({
    where: { id },
    include: {
      objects: true,
      regions: true,
      relations: true,
      annotations: true,
      selections: true,
      outputs: true,
      agentRuns: { include: { output: true } },
    },
  });
  if (!row) return null;

  return {
    id: row.id,
    title: row.title,
    owner_id: row.ownerId,
    version: row.version,
    metadata: parseCanvasMetadata(row.metadata),
    objects: row.objects.map(parseObject),
    regions: row.regions.map(parseRegion),
    relations: row.relations.map(parseRelation),
    annotations: row.annotations.map(parseAnnotation),
    selections: row.selections.map(parseSelectionSnapshot),
    outputs: row.outputs.map(parseOutput),
    agent_runs: row.agentRuns.map(parseAgentRun),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export async function getCanvasTitle(id: string): Promise<string | null> {
  const row = await prisma.canvas.findUnique({
    where: { id },
    select: { title: true },
  });
  return row?.title ?? null;
}

export async function updateCanvas(
  id: string,
  patch: { title?: string; metadata?: CanvasMetadata; version?: number },
): Promise<void> {
  await prisma.canvas.update({
    where: { id },
    data: {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.metadata !== undefined ? { metadata: serializeCanvasMetadata(patch.metadata) } : {}),
      ...(patch.version !== undefined ? { version: patch.version } : {}),
    },
  });
}

export async function deleteCanvas(id: string): Promise<void> {
  await prisma.canvas.delete({ where: { id } });
}

/** Ensure a canvas exists; if not, create it. Used for the demo route. */
export async function ensureCanvas(id: string, title: string): Promise<CanvasDSL> {
  const existing = await getCanvasById(id);
  if (existing) return existing;
  return createCanvasRecord({ title });
}

// ────────────────────────────────────────────────────────────────
// Agent profile repository (seeded, not canvas-scoped)
// ────────────────────────────────────────────────────────────────

export async function upsertAgentProfile(agent: AgentProfile): Promise<AgentProfile> {
  const { id: _id, ...data } = serializeAgentProfile(agent);
  const row = await prisma.agentProfile.upsert({
    where: { role: agent.role },
    create: { id: agent.id, ...data },
    update: data,
  });
  return parseAgentProfile(row);
}

export async function listAgentProfiles(): Promise<AgentProfile[]> {
  await ensureAgentProfilesSeeded();
  const rows = await prisma.agentProfile.findMany({ orderBy: { role: "asc" } });
  return rows.map(parseAgentProfile);
}

export async function getAgentProfile(id: string): Promise<AgentProfile | null> {
  await ensureAgentProfilesSeeded();
  const row = await prisma.agentProfile.findUnique({ where: { id } });
  return row ? parseAgentProfile(row) : null;
}

export async function getAgentProfileByRole(role: string): Promise<AgentProfile | null> {
  await ensureAgentProfilesSeeded();
  const row = await prisma.agentProfile.findUnique({ where: { role } });
  return row ? parseAgentProfile(row) : null;
}

let agentProfilesSeeded = false;

async function ensureAgentProfilesSeeded(): Promise<void> {
  if (agentProfilesSeeded) return;
  const count = await prisma.agentProfile.count();
  if (count === 0) {
    for (const agent of BUILT_IN_AGENTS) {
      await upsertAgentProfile(agent);
    }
  }
  agentProfilesSeeded = true;
}
