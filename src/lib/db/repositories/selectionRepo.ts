// SelectionSnapshot repository.

import { prisma } from "@/lib/db/client";
import {
  parseSelectionSnapshot,
  serializeSelectionSnapshot,
} from "@/lib/dsl/serializer";
import type { SelectionSnapshot } from "@/lib/dsl/types";

export async function createSelectionSnapshotRecord(sel: SelectionSnapshot): Promise<SelectionSnapshot> {
  const data = serializeSelectionSnapshot(sel);
  const row = await prisma.selectionSnapshot.create({ data });
  return parseSelectionSnapshot(row);
}

export async function getSelectionSnapshotById(id: string): Promise<SelectionSnapshot | null> {
  const row = await prisma.selectionSnapshot.findUnique({ where: { id } });
  return row ? parseSelectionSnapshot(row) : null;
}

/** Load snapshot with full data (no extra joins needed — snapshot field holds everything). */
export async function getSelectionSnapshotWithData(id: string): Promise<SelectionSnapshot | null> {
  return getSelectionSnapshotById(id);
}

export async function listSelectionSnapshotsByCanvas(canvasId: string): Promise<SelectionSnapshot[]> {
  const rows = await prisma.selectionSnapshot.findMany({
    where: { canvasId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(parseSelectionSnapshot);
}
