// Canvas repository — load/save the full DSL tree.
//
// The canvas repo is the entry point for "give me everything I need to render
// a workspace". It eagerly loads all child entities so the client can hydrate
// its Zustand stores in one round trip.

import { getCloudflareEnv } from "@/lib/cloudflare/env";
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
import { withConfiguredModel } from "@/lib/db/repositories/appSettingRepo";

type PrismaClient = typeof import("@/lib/db/client")["prisma"];

interface CanvasRow {
  id: string;
  title: string;
  ownerId: string;
  version: number;
  metadata: string;
  createdAt: string;
  updatedAt: string;
}

async function getPrisma(): Promise<PrismaClient> {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function toDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  return value ? new Date(value) : new Date();
}

function mapCanvasRow(row: CanvasRow): CanvasDSL {
  return {
    id: row.id,
    title: row.title,
    owner_id: row.ownerId,
    version: row.version,
    metadata: parseCanvasMetadata(row.metadata),
    objects: [],
    regions: [],
    relations: [],
    annotations: [],
    selections: [],
    outputs: [],
    agent_runs: [],
    created_at: toDate(row.createdAt).toISOString(),
    updated_at: toDate(row.updatedAt).toISOString(),
  };
}

async function d1All<T>(sql: string, ...bindings: unknown[]): Promise<T[]> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return [];
  const statement = db.prepare(sql).bind(...bindings);
  const { results } = await statement.all<T>();
  return results ?? [];
}

async function d1First<T>(sql: string, ...bindings: unknown[]): Promise<T | null> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return null;
  return db.prepare(sql).bind(...bindings).first<T>();
}

// ────────────────────────────────────────────────────────────────
// Canvas CRUD
// ────────────────────────────────────────────────────────────────

export async function createCanvasRecord(input: {
  title: string;
  ownerId?: string;
  metadata?: CanvasMetadata;
}): Promise<CanvasDSL> {
  const canvas = createCanvas(input);
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db
      .prepare(
        'INSERT INTO "Canvas" (id, title, ownerId, version, metadata, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(
        canvas.id,
        canvas.title,
        canvas.owner_id,
        canvas.version,
        serializeCanvasMetadata(canvas.metadata),
        canvas.updated_at,
      )
      .run();
    return canvas;
  }

  const prisma = await getPrisma();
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
  if (getCloudflareEnv()?.DB) {
    const rows = ownerId
      ? await d1All<CanvasRow>(
          'SELECT id, title, ownerId, version, metadata, createdAt, updatedAt FROM "Canvas" WHERE ownerId = ? ORDER BY updatedAt DESC',
          ownerId,
        )
      : await d1All<CanvasRow>(
          'SELECT id, title, ownerId, version, metadata, createdAt, updatedAt FROM "Canvas" ORDER BY updatedAt DESC',
        );
    return rows.map(mapCanvasRow);
  }

  const prisma = await getPrisma();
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
  if (getCloudflareEnv()?.DB) {
    const row = await d1First<CanvasRow>(
      'SELECT id, title, ownerId, version, metadata, createdAt, updatedAt FROM "Canvas" WHERE id = ? LIMIT 1',
      id,
    );
    if (!row) return null;

    const [objects, regions, relations, annotations, selections, outputs, agentRuns] = await Promise.all([
      d1All<any>('SELECT * FROM "CanvasObject" WHERE canvasId = ? ORDER BY createdAt ASC', id),
      d1All<any>('SELECT * FROM "Region" WHERE canvasId = ? ORDER BY createdAt ASC', id),
      d1All<any>('SELECT * FROM "Relation" WHERE canvasId = ? ORDER BY createdAt ASC', id),
      d1All<any>('SELECT * FROM "Annotation" WHERE canvasId = ? ORDER BY createdAt ASC', id),
      d1All<any>('SELECT * FROM "SelectionSnapshot" WHERE canvasId = ? ORDER BY createdAt ASC', id),
      d1All<any>('SELECT * FROM "Output" WHERE canvasId = ? ORDER BY createdAt ASC', id),
      d1All<any>('SELECT * FROM "AgentRun" WHERE canvasId = ? ORDER BY createdAt ASC', id),
    ]);

    return {
      ...mapCanvasRow(row),
      objects: objects.map((item) => parseObject({
        ...item,
        createdAt: toDate(item.createdAt),
        updatedAt: toDate(item.updatedAt),
      })),
      regions: regions.map((item) => parseRegion({
        ...item,
        createdAt: toDate(item.createdAt),
        updatedAt: toDate(item.updatedAt),
      })),
      relations: relations.map((item) => parseRelation({
        ...item,
        createdAt: toDate(item.createdAt),
      })),
      annotations: annotations.map((item) => parseAnnotation({
        ...item,
        persistent: Boolean(item.persistent),
        createdAt: toDate(item.createdAt),
        updatedAt: toDate(item.updatedAt),
      })),
      selections: selections.map((item) => parseSelectionSnapshot({
        ...item,
        createdAt: toDate(item.createdAt),
      })),
      outputs: outputs.map((item) => parseOutput({
        ...item,
        createdAt: toDate(item.createdAt),
        updatedAt: toDate(item.updatedAt),
      })),
      // Join each AgentRun to its Output (1-1 via Output.agentRunId).
      // The Prisma path does this via `agentRuns: { include: { output: true } }`;
      // on D1 we build the lookup map from the already-fetched outputs.
      agent_runs: (() => {
        const outputIdByRunId = new Map<string, string>();
        for (const o of outputs) {
          const runId = o.agentRunId as string | undefined;
          if (runId) outputIdByRunId.set(runId, o.id);
        }
        return agentRuns.map((item) => parseAgentRun({
          ...item,
          output: outputIdByRunId.has(item.id) ? { id: outputIdByRunId.get(item.id)! } : null,
          startedAt: item.startedAt ? toDate(item.startedAt) : null,
          finishedAt: item.finishedAt ? toDate(item.finishedAt) : null,
          createdAt: toDate(item.createdAt),
          updatedAt: toDate(item.updatedAt),
        }));
      })(),
    };
  }

  const prisma = await getPrisma();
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
  if (getCloudflareEnv()?.DB) {
    const row = await d1First<{ title: string }>('SELECT title FROM "Canvas" WHERE id = ? LIMIT 1', id);
    return row?.title ?? null;
  }

  const prisma = await getPrisma();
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
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const existing = await getCanvasById(id);
    if (!existing) return;
    await db
      .prepare('UPDATE "Canvas" SET title = ?, metadata = ?, version = ?, updatedAt = ? WHERE id = ?')
      .bind(
        patch.title ?? existing.title,
        patch.metadata !== undefined ? serializeCanvasMetadata(patch.metadata) : serializeCanvasMetadata(existing.metadata),
        patch.version ?? existing.version,
        new Date().toISOString(),
        id,
      )
      .run();
    return;
  }

  const prisma = await getPrisma();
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
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db.prepare('DELETE FROM "Canvas" WHERE id = ?').bind(id).run();
    return;
  }

  const prisma = await getPrisma();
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
  if (getCloudflareEnv()?.DB) {
    return agent;
  }

  const prisma = await getPrisma();
  const { id: _id, ...data } = serializeAgentProfile(agent);
  const row = await prisma.agentProfile.upsert({
    where: { role: agent.role },
    create: { id: agent.id, ...data },
    update: data,
  });
  return parseAgentProfile(row);
}

export async function listAgentProfiles(): Promise<AgentProfile[]> {
  if (getCloudflareEnv()?.DB) {
    return Promise.all(BUILT_IN_AGENTS.map(withConfiguredModel));
  }

  await ensureAgentProfilesSeeded();
  const prisma = await getPrisma();
  const rows = await prisma.agentProfile.findMany({ orderBy: { role: "asc" } });
  return Promise.all(rows.map((row) => withConfiguredModel(parseAgentProfile(row))));
}

export async function getAgentProfile(id: string): Promise<AgentProfile | null> {
  if (getCloudflareEnv()?.DB) {
    const agent = BUILT_IN_AGENTS.find((item) => item.id === id);
    return agent ? withConfiguredModel(agent) : null;
  }

  await ensureAgentProfilesSeeded();
  const prisma = await getPrisma();
  const row = await prisma.agentProfile.findUnique({ where: { id } });
  return row ? withConfiguredModel(parseAgentProfile(row)) : null;
}

export async function getAgentProfileByRole(role: string): Promise<AgentProfile | null> {
  if (getCloudflareEnv()?.DB) {
    const agent = BUILT_IN_AGENTS.find((item) => item.role === role);
    return agent ? withConfiguredModel(agent) : null;
  }

  await ensureAgentProfilesSeeded();
  const prisma = await getPrisma();
  const row = await prisma.agentProfile.findUnique({ where: { role } });
  return row ? withConfiguredModel(parseAgentProfile(row)) : null;
}

let agentProfilesSeeded = false;

async function ensureAgentProfilesSeeded(): Promise<void> {
  if (agentProfilesSeeded) return;
  const prisma = await getPrisma();
  const count = await prisma.agentProfile.count();
  if (count === 0) {
    for (const agent of BUILT_IN_AGENTS) {
      await upsertAgentProfile(agent);
    }
  }
  agentProfilesSeeded = true;
}
