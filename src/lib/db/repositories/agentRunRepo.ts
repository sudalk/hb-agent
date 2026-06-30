// AgentRun repository.

import { getCloudflareEnv } from "@/lib/cloudflare/env";
import {
  parseAgentRun,
  serializeAgentProfile,
  serializeAgentRunFields,
} from "@/lib/dsl/serializer";
import type { AgentContextSummary, AgentRun, AgentUnderstanding, RunProgressEntry, RunStep, ExecutionPlan } from "@/lib/dsl/types";
import { BUILT_IN_AGENTS } from "@/lib/agents/profiles";

type PrismaClient = typeof import("@/lib/db/client")["prisma"];

async function getPrisma(): Promise<PrismaClient> {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function toDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  return value ? new Date(value) : new Date();
}

async function getOutputIdForRun(runId: string): Promise<string | undefined> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return undefined;
  const row = await db.prepare('SELECT id FROM "Output" WHERE agentRunId = ? LIMIT 1').bind(runId).first<{ id: string }>();
  return row?.id;
}

async function mapAgentRunRow(row: any): Promise<AgentRun> {
  const outputId = await getOutputIdForRun(row.id);
  return parseAgentRun({
    ...row,
    startedAt: row.startedAt ? toDate(row.startedAt) : null,
    finishedAt: row.finishedAt ? toDate(row.finishedAt) : null,
    createdAt: toDate(row.createdAt),
    updatedAt: toDate(row.updatedAt),
    output: outputId ? { id: outputId } : null,
  });
}

async function ensureD1AgentProfile(agentId: string): Promise<void> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return;
  const existing = await db.prepare('SELECT id FROM "AgentProfile" WHERE id = ? LIMIT 1').bind(agentId).first();
  if (existing) return;

  const agent = BUILT_IN_AGENTS.find((item) => item.id === agentId);
  if (!agent) return;
  const data = serializeAgentProfile(agent);
  await db
    .prepare(
      'INSERT INTO "AgentProfile" (id, name, role, description, capabilities, inputTypes, outputTypes, defaultActions, systemPrompt, outputSchemaId, model, temperature, metadata, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      data.id,
      data.name,
      data.role,
      data.description,
      data.capabilities,
      data.inputTypes,
      data.outputTypes,
      data.defaultActions,
      data.systemPrompt,
      data.outputSchemaId,
      data.model,
      data.temperature,
      data.metadata,
      new Date().toISOString(),
    )
    .run();
}

export async function createAgentRunRecord(input: {
  id: string;
  canvasId: string;
  agentId: string;
  selectionId: string;
  annotationId?: string;
}): Promise<AgentRun> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await ensureD1AgentProfile(input.agentId);
    await db
      .prepare(
        'INSERT INTO "AgentRun" (id, canvasId, agentId, selectionId, annotationId, status, progress, steps, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(input.id, input.canvasId, input.agentId, input.selectionId, input.annotationId ?? null, "pending", "[]", "[]", new Date().toISOString())
      .run();
    const created = await getAgentRunById(input.id);
    if (created) return created;
  }

  const prisma = await getPrisma();
  const row = await prisma.agentRun.create({
    data: {
      id: input.id,
      canvasId: input.canvasId,
      agentId: input.agentId,
      selectionId: input.selectionId,
      annotationId: input.annotationId ?? null,
      status: "pending",
    },
    include: { output: true },
  });
  return parseAgentRun(row);
}

export async function getAgentRunById(id: string): Promise<AgentRun | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const row = await db.prepare('SELECT * FROM "AgentRun" WHERE id = ? LIMIT 1').bind(id).first<any>();
    return row ? mapAgentRunRow(row) : null;
  }

  const prisma = await getPrisma();
  const row = await prisma.agentRun.findUnique({
    where: { id },
    include: { output: true },
  });
  return row ? parseAgentRun(row) : null;
}

export async function listAgentRunsByCanvas(canvasId: string): Promise<AgentRun[]> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const { results } = await db
      .prepare('SELECT * FROM "AgentRun" WHERE canvasId = ? ORDER BY createdAt DESC')
      .bind(canvasId)
      .all<any>();
    return Promise.all((results ?? []).map(mapAgentRunRow));
  }

  const prisma = await getPrisma();
  const rows = await prisma.agentRun.findMany({
    where: { canvasId },
    orderBy: { createdAt: "desc" },
    include: { output: true },
  });
  return rows.map(parseAgentRun);
}

export async function updateAgentRun(
  id: string,
  patch: {
    understanding?: AgentUnderstanding;
    contextSummary?: AgentContextSummary;
    progress?: RunProgressEntry[];
    steps?: RunStep[];
    plan?: ExecutionPlan;
    status?: AgentRun["status"];
    error?: string | null;
    startedAt?: string;
    finishedAt?: string;
    annotationId?: string;
  },
): Promise<AgentRun | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const existing = await getAgentRunById(id);
    if (!existing) return null;
    const data = serializeAgentRunFields({ id, ...patch });
    await db
      .prepare(
        'UPDATE "AgentRun" SET understanding = ?, contextSummary = ?, progress = ?, steps = ?, plan = ?, status = ?, error = ?, startedAt = ?, finishedAt = ?, annotationId = ?, updatedAt = ? WHERE id = ?',
      )
      .bind(
        data.understanding !== undefined ? data.understanding : existing.understanding ? JSON.stringify(existing.understanding) : null,
        data.contextSummary !== undefined ? data.contextSummary : existing.context_summary ? JSON.stringify(existing.context_summary) : null,
        data.progress !== undefined ? data.progress : JSON.stringify(existing.progress ?? []),
        data.steps !== undefined ? data.steps : JSON.stringify(existing.steps ?? []),
        data.plan !== undefined ? data.plan : existing.plan ? JSON.stringify(existing.plan) : null,
        data.status ?? existing.status,
        data.error !== undefined ? data.error : existing.error ?? null,
        data.startedAt ? data.startedAt.toISOString() : existing.started_at ?? null,
        data.finishedAt ? data.finishedAt.toISOString() : existing.finished_at ?? null,
        data.annotationId !== undefined ? data.annotationId : existing.annotation_id ?? null,
        new Date().toISOString(),
        id,
      )
      .run();
    return getAgentRunById(id);
  }

  const data = serializeAgentRunFields({ id, ...patch });
  const prisma = await getPrisma();
  const row = await prisma.agentRun.update({
    where: { id },
    data,
    include: { output: true },
  });
  return parseAgentRun(row);
}

/**
 * Note: AgentRun.outputId is a virtual field backed by Output.agentRunId.
 * To "attach" an output, just create the Output with agentRunId set — the
 * relation resolves automatically. This helper is a no-op kept for symmetry.
 */
export async function attachOutputToRun(_runId: string, _outputId: string): Promise<void> {
  // No-op: FK lives on Output.agentRunId, not on AgentRun.
}

/**
 * Delete an agent run + its output (cascade).
 * Also cleans up any objects/relations created from that output.
 */
export async function deleteAgentRunRecord(id: string): Promise<void> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const outputRow = await db.prepare('SELECT id, canvasId FROM "Output" WHERE agentRunId = ? LIMIT 1').bind(id).first<{ id: string; canvasId: string }>();
    if (outputRow) {
      await db.prepare('DELETE FROM "Output" WHERE id = ?').bind(outputRow.id).run();
    }
    await db.prepare('DELETE FROM "AgentRun" WHERE id = ?').bind(id).run();
    return;
  }

  const prisma = await getPrisma();
  // 1. Find the output (if any) and delete objects created from it
  const run = await prisma.agentRun.findUnique({
    where: { id },
    include: { output: true },
  });
  if (!run) return;

  if (run.output) {
    // Delete objects whose metadata references this output
    const objects = await prisma.canvasObject.findMany({
      where: {
        canvasId: run.canvasId,
        metadata: { contains: run.output.id },
      },
      select: { id: true },
    });
    const objIds = objects.map((o) => o.id);

    if (objIds.length > 0) {
      // Delete relations referencing these objects
      await prisma.relation.deleteMany({
        where: {
          OR: [
            { fromObjectId: { in: objIds } },
            { toObjectId: { in: objIds } },
          ],
        },
      });
      await prisma.canvasObject.deleteMany({
        where: { id: { in: objIds } },
      });
    }

    // Delete the output itself
    await prisma.output.delete({ where: { id: run.output.id } });
  }

  // 2. Delete the run
  await prisma.agentRun.delete({ where: { id } });
}
