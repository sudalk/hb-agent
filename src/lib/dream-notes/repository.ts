import { getCloudflareEnv } from "@/lib/cloudflare/env";
import type { DreamNote, DreamNoteIntent, DreamNoteTurn, DreamNoteTurnStatus, DreamNoteWithTurns } from "@/lib/dream-notes/types";

type PrismaClient = typeof import("@/lib/db/client")["prisma"];

async function getPrisma(): Promise<PrismaClient> {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function toDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  return value ? new Date(value) : new Date();
}

function parseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function mapNoteRow(row: any): DreamNote {
  return {
    id: row.id,
    owner_id: row.ownerId,
    title: row.title,
    memory: row.memory ?? "",
    persona: row.persona ?? undefined,
    metadata: parseJsonObject(row.metadata),
    created_at: toDate(row.createdAt).toISOString(),
    updated_at: toDate(row.updatedAt).toISOString(),
  };
}

function mapTurnRow(row: any): DreamNoteTurn {
  return {
    id: row.id,
    note_id: row.noteId,
    input_image_url: row.inputImageUrl,
    transcription: row.transcription,
    language: row.language,
    intent: row.intent === "draw" ? "draw" : "text",
    reply_text: row.replyText ?? undefined,
    draw_prompt: row.drawPrompt ?? undefined,
    output_image_url: row.outputImageUrl ?? undefined,
    status: row.status === "failed" || row.status === "pending" ? row.status : "done",
    error: row.error ?? undefined,
    metadata: parseJsonObject(row.metadata),
    created_at: toDate(row.createdAt).toISOString(),
  };
}

async function d1All<T>(sql: string, ...bindings: unknown[]): Promise<T[]> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return [];
  const { results } = await db.prepare(sql).bind(...bindings).all<T>();
  return results ?? [];
}

async function d1First<T>(sql: string, ...bindings: unknown[]): Promise<T | null> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return null;
  return db.prepare(sql).bind(...bindings).first<T>();
}

export async function listDreamNotes(ownerId: string): Promise<DreamNote[]> {
  if (getCloudflareEnv()?.DB) {
    const rows = await d1All<any>(
      'SELECT * FROM "DreamNote" WHERE ownerId = ? ORDER BY updatedAt DESC',
      ownerId,
    );
    return rows.map(mapNoteRow);
  }

  const prisma = await getPrisma();
  const rows = await prisma.dreamNote.findMany({
    where: { ownerId },
    orderBy: { updatedAt: "desc" },
  });
  return rows.map(mapNoteRow);
}

export async function createDreamNote(input: {
  ownerId: string;
  title: string;
  persona?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<DreamNote> {
  const db = getCloudflareEnv()?.DB;
  const metadata = JSON.stringify(input.metadata ?? {});
  if (db) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await db
      .prepare(
        'INSERT INTO "DreamNote" (id, ownerId, title, persona, metadata, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(id, input.ownerId, input.title, input.persona ?? null, metadata, now)
      .run();
    const note = await getDreamNoteById(id, input.ownerId);
    if (!note) throw new Error("Failed to create dream note");
    return note;
  }

  const prisma = await getPrisma();
  const row = await prisma.dreamNote.create({
    data: {
      ownerId: input.ownerId,
      title: input.title,
      persona: input.persona ?? null,
      metadata,
    },
  });
  return mapNoteRow(row);
}

export async function getDreamNoteById(id: string, ownerId: string): Promise<DreamNoteWithTurns | null> {
  if (getCloudflareEnv()?.DB) {
    const row = await d1First<any>(
      'SELECT * FROM "DreamNote" WHERE id = ? AND ownerId = ? LIMIT 1',
      id,
      ownerId,
    );
    if (!row) return null;
    const turns = await listDreamNoteTurns(id);
    return { ...mapNoteRow(row), turns };
  }

  const prisma = await getPrisma();
  const row = await prisma.dreamNote.findFirst({
    where: { id, ownerId },
    include: { turns: { orderBy: { createdAt: "asc" } } },
  });
  if (!row) return null;
  return {
    ...mapNoteRow(row),
    turns: row.turns.map(mapTurnRow),
  };
}

export async function updateDreamNote(
  id: string,
  ownerId: string,
  patch: { title?: string; memory?: string; persona?: string | null; metadata?: Record<string, unknown> },
): Promise<DreamNote | null> {
  const existing = await getDreamNoteById(id, ownerId);
  if (!existing) return null;

  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db
      .prepare(
        'UPDATE "DreamNote" SET title = ?, memory = ?, persona = ?, metadata = ?, updatedAt = ? WHERE id = ? AND ownerId = ?',
      )
      .bind(
        patch.title ?? existing.title,
        patch.memory ?? existing.memory,
        patch.persona !== undefined ? patch.persona : existing.persona ?? null,
        JSON.stringify(patch.metadata ?? existing.metadata),
        new Date().toISOString(),
        id,
        ownerId,
      )
      .run();
    return getDreamNoteById(id, ownerId);
  }

  const prisma = await getPrisma();
  const row = await prisma.dreamNote.update({
    where: { id },
    data: {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.memory !== undefined ? { memory: patch.memory } : {}),
      ...(patch.persona !== undefined ? { persona: patch.persona } : {}),
      ...(patch.metadata !== undefined ? { metadata: JSON.stringify(patch.metadata) } : {}),
    },
  });
  return mapNoteRow(row);
}

export async function deleteDreamNote(id: string, ownerId: string): Promise<boolean> {
  const existing = await getDreamNoteById(id, ownerId);
  if (!existing) return false;

  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db.prepare('DELETE FROM "DreamNote" WHERE id = ? AND ownerId = ?').bind(id, ownerId).run();
    return true;
  }

  const prisma = await getPrisma();
  await prisma.dreamNote.delete({ where: { id } });
  return true;
}

export async function listDreamNoteTurns(noteId: string): Promise<DreamNoteTurn[]> {
  if (getCloudflareEnv()?.DB) {
    const rows = await d1All<any>(
      'SELECT * FROM "DreamNoteTurn" WHERE noteId = ? ORDER BY createdAt ASC',
      noteId,
    );
    return rows.map(mapTurnRow);
  }

  const prisma = await getPrisma();
  const rows = await prisma.dreamNoteTurn.findMany({
    where: { noteId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(mapTurnRow);
}

export async function getDreamNoteTurnById(noteId: string, id: string): Promise<DreamNoteTurn | null> {
  if (getCloudflareEnv()?.DB) {
    const row = await d1First<any>(
      'SELECT * FROM "DreamNoteTurn" WHERE id = ? AND noteId = ? LIMIT 1',
      id,
      noteId,
    );
    return row ? mapTurnRow(row) : null;
  }

  const prisma = await getPrisma();
  const row = await prisma.dreamNoteTurn.findFirst({
    where: { id, noteId },
  });
  return row ? mapTurnRow(row) : null;
}

export async function createDreamNoteTurn(input: {
  noteId: string;
  inputImageUrl: string;
  transcription: string;
  language: string;
  intent: "text" | "draw";
  replyText?: string | null;
  drawPrompt?: string | null;
  outputImageUrl?: string | null;
  status?: "pending" | "done" | "failed";
  error?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<DreamNoteTurn> {
  const metadata = JSON.stringify(input.metadata ?? {});
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const id = crypto.randomUUID();
    await db
      .prepare(
        'INSERT INTO "DreamNoteTurn" (id, noteId, inputImageUrl, transcription, language, intent, replyText, drawPrompt, outputImageUrl, status, error, metadata) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        id,
        input.noteId,
        input.inputImageUrl,
        input.transcription,
        input.language,
        input.intent,
        input.replyText ?? null,
        input.drawPrompt ?? null,
        input.outputImageUrl ?? null,
        input.status ?? "done",
        input.error ?? null,
        metadata,
      )
      .run();
    await db
      .prepare('UPDATE "DreamNote" SET updatedAt = ? WHERE id = ?')
      .bind(new Date().toISOString(), input.noteId)
      .run();
    const row = await d1First<any>('SELECT * FROM "DreamNoteTurn" WHERE id = ? LIMIT 1', id);
    if (!row) throw new Error("Failed to create dream note turn");
    return mapTurnRow(row);
  }

  const prisma = await getPrisma();
  const row = await prisma.dreamNoteTurn.create({
    data: {
      noteId: input.noteId,
      inputImageUrl: input.inputImageUrl,
      transcription: input.transcription,
      language: input.language,
      intent: input.intent,
      replyText: input.replyText ?? null,
      drawPrompt: input.drawPrompt ?? null,
      outputImageUrl: input.outputImageUrl ?? null,
      status: input.status ?? "done",
      error: input.error ?? null,
      metadata,
    },
  });
  await prisma.dreamNote.update({
    where: { id: input.noteId },
    data: { updatedAt: new Date() },
  }).catch(() => {});
  return mapTurnRow(row);
}

export async function updateDreamNoteTurn(
  noteId: string,
  id: string,
  patch: {
    transcription?: string;
    language?: string;
    intent?: DreamNoteIntent;
    replyText?: string | null;
    drawPrompt?: string | null;
    outputImageUrl?: string | null;
    status?: DreamNoteTurnStatus;
    error?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<DreamNoteTurn | null> {
  const existing = await getDreamNoteTurnById(noteId, id);
  if (!existing) return null;

  const db = getCloudflareEnv()?.DB;
  const metadata = JSON.stringify(patch.metadata ?? existing.metadata);
  if (db) {
    await db
      .prepare(
        'UPDATE "DreamNoteTurn" SET transcription = ?, language = ?, intent = ?, replyText = ?, drawPrompt = ?, outputImageUrl = ?, status = ?, error = ?, metadata = ? WHERE id = ? AND noteId = ?',
      )
      .bind(
        patch.transcription ?? existing.transcription,
        patch.language ?? existing.language,
        patch.intent ?? existing.intent,
        patch.replyText !== undefined ? patch.replyText : existing.reply_text ?? null,
        patch.drawPrompt !== undefined ? patch.drawPrompt : existing.draw_prompt ?? null,
        patch.outputImageUrl !== undefined ? patch.outputImageUrl : existing.output_image_url ?? null,
        patch.status ?? existing.status,
        patch.error !== undefined ? patch.error : existing.error ?? null,
        metadata,
        id,
        noteId,
      )
      .run();
    await db
      .prepare('UPDATE "DreamNote" SET updatedAt = ? WHERE id = ?')
      .bind(new Date().toISOString(), noteId)
      .run();
    return getDreamNoteTurnById(noteId, id);
  }

  const prisma = await getPrisma();
  const row = await prisma.dreamNoteTurn.update({
    where: { id },
    data: {
      ...(patch.transcription !== undefined ? { transcription: patch.transcription } : {}),
      ...(patch.language !== undefined ? { language: patch.language } : {}),
      ...(patch.intent !== undefined ? { intent: patch.intent } : {}),
      ...(patch.replyText !== undefined ? { replyText: patch.replyText } : {}),
      ...(patch.drawPrompt !== undefined ? { drawPrompt: patch.drawPrompt } : {}),
      ...(patch.outputImageUrl !== undefined ? { outputImageUrl: patch.outputImageUrl } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.error !== undefined ? { error: patch.error } : {}),
      ...(patch.metadata !== undefined ? { metadata } : {}),
    },
  });
  await prisma.dreamNote.update({
    where: { id: noteId },
    data: { updatedAt: new Date() },
  }).catch(() => {});
  return mapTurnRow(row);
}
