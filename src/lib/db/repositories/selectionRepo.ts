// SelectionSnapshot repository.

import { getCloudflareEnv } from "@/lib/cloudflare/env";
import {
  parseSelectionSnapshot,
  serializeSelectionSnapshot,
} from "@/lib/dsl/serializer";
import type { SelectionSnapshot } from "@/lib/dsl/types";

type PrismaClient = typeof import("@/lib/db/client")["prisma"];

async function getPrisma(): Promise<PrismaClient> {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function toDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  return value ? new Date(value) : new Date();
}

function mapSelectionRow(row: any): SelectionSnapshot {
  return parseSelectionSnapshot({ ...row, createdAt: toDate(row.createdAt) });
}

export async function createSelectionSnapshotRecord(sel: SelectionSnapshot): Promise<SelectionSnapshot> {
  const data = serializeSelectionSnapshot(sel);
  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db
      .prepare(
        'INSERT INTO "SelectionSnapshot" (id, canvasId, objectIds, regionIds, annotationIds, imageRegions, snapshot) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(data.id, data.canvasId, data.objectIds, data.regionIds, data.annotationIds, data.imageRegions, data.snapshot)
      .run();
    const created = await getSelectionSnapshotById(sel.id);
    if (created) return created;
  }

  const prisma = await getPrisma();
  const row = await prisma.selectionSnapshot.create({ data });
  return parseSelectionSnapshot(row);
}

export async function getSelectionSnapshotById(id: string): Promise<SelectionSnapshot | null> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const row = await db.prepare('SELECT * FROM "SelectionSnapshot" WHERE id = ? LIMIT 1').bind(id).first<any>();
    return row ? mapSelectionRow(row) : null;
  }

  const prisma = await getPrisma();
  const row = await prisma.selectionSnapshot.findUnique({ where: { id } });
  return row ? parseSelectionSnapshot(row) : null;
}

/** Load snapshot with full data (no extra joins needed — snapshot field holds everything). */
export async function getSelectionSnapshotWithData(id: string): Promise<SelectionSnapshot | null> {
  return getSelectionSnapshotById(id);
}

export async function listSelectionSnapshotsByCanvas(canvasId: string): Promise<SelectionSnapshot[]> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const { results } = await db
      .prepare('SELECT * FROM "SelectionSnapshot" WHERE canvasId = ? ORDER BY createdAt DESC')
      .bind(canvasId)
      .all<any>();
    return (results ?? []).map(mapSelectionRow);
  }

  const prisma = await getPrisma();
  const rows = await prisma.selectionSnapshot.findMany({
    where: { canvasId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(parseSelectionSnapshot);
}
