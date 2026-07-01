// Output repository.

import { getCloudflareEnv } from "@/lib/cloudflare/env";
import { parseOutput, serializeOutput } from "@/lib/dsl/serializer";
import type { Output, OutputStatus } from "@/lib/dsl/types";

type PrismaClient = typeof import("@/lib/db/client")["prisma"];

async function getPrisma(): Promise<PrismaClient> {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function toDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  return value ? new Date(value) : new Date();
}

function mapOutputRow(row: any): Output {
  return parseOutput({ ...row, createdAt: toDate(row.createdAt), updatedAt: toDate(row.updatedAt) });
}

export async function createOutputRecord(out: Output): Promise<Output> {
  const data = serializeOutput(out);
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db
      .prepare(
        'INSERT INTO "Output" (id, canvasId, agentRunId, source, type, title, content, status, parentOutputId, relationsGenerated, metadata, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        data.id,
        data.canvasId,
        data.agentRunId,
        data.source,
        data.type,
        data.title,
        data.content,
        data.status,
        data.parentOutputId,
        data.relationsGenerated,
        data.metadata,
        new Date().toISOString(),
      )
      .run();
    const created = await getOutputById(out.id);
    if (created) return created;
  }

  const prisma = await getPrisma();
  // Output.agentRunId has a unique constraint — Output is 1-1 with AgentRun.
  // Creating the Output automatically links it back to the AgentRun via the
  // reverse relation (AgentRun.output). No explicit update on AgentRun needed.
  const row = await prisma.output.create({ data });
  return parseOutput(row);
}

export async function getOutputById(id: string): Promise<Output | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const row = await db.prepare('SELECT * FROM "Output" WHERE id = ? LIMIT 1').bind(id).first<any>();
    return row ? mapOutputRow(row) : null;
  }

  const prisma = await getPrisma();
  const row = await prisma.output.findUnique({ where: { id } });
  return row ? parseOutput(row) : null;
}

export async function listOutputsByCanvas(canvasId: string, status?: OutputStatus): Promise<Output[]> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const query = status
      ? db.prepare('SELECT * FROM "Output" WHERE canvasId = ? AND status = ? ORDER BY createdAt DESC').bind(canvasId, status)
      : db.prepare('SELECT * FROM "Output" WHERE canvasId = ? ORDER BY createdAt DESC').bind(canvasId);
    const { results } = await query.all<any>();
    return (results ?? []).map(mapOutputRow);
  }

  const prisma = await getPrisma();
  const rows = await prisma.output.findMany({
    where: status ? { canvasId, status } : { canvasId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(parseOutput);
}

export async function updateOutput(
  id: string,
  patch: {
    status?: OutputStatus;
    title?: string;
    content?: Output["content"];
    parentOutputId?: string | null;
    relationsGenerated?: string[];
  },
): Promise<Output | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const existing = await getOutputById(id);
    if (!existing) return null;
    await db
      .prepare(
        'UPDATE "Output" SET status = ?, title = ?, content = ?, parentOutputId = ?, relationsGenerated = ?, updatedAt = ? WHERE id = ?',
      )
      .bind(
        patch.status ?? existing.status,
        patch.title ?? existing.title,
        patch.content !== undefined ? JSON.stringify(patch.content) : JSON.stringify(existing.content),
        patch.parentOutputId !== undefined ? patch.parentOutputId : existing.parent_output_id ?? null,
        patch.relationsGenerated !== undefined ? JSON.stringify(patch.relationsGenerated) : JSON.stringify(existing.relations_generated ?? []),
        new Date().toISOString(),
        id,
      )
      .run();
    return getOutputById(id);
  }

  const data: Record<string, unknown> = {};
  if (patch.status !== undefined) data.status = patch.status;
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.content !== undefined) data.content = JSON.stringify(patch.content);
  if (patch.parentOutputId !== undefined) data.parentOutputId = patch.parentOutputId;
  if (patch.relationsGenerated !== undefined) {
    data.relationsGenerated = JSON.stringify(patch.relationsGenerated);
  }

  const prisma = await getPrisma();
  const row = await prisma.output.update({ where: { id }, data });
  return parseOutput(row);
}

export async function deleteOutput(id: string): Promise<void> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db.prepare('DELETE FROM "Output" WHERE id = ?').bind(id).run();
    return;
  }

  const prisma = await getPrisma();
  await prisma.output.delete({ where: { id } });
}
