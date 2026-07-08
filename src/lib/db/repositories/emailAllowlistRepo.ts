import { conflict, notFound } from "@/lib/api/response";
import { getCloudflareEnv } from "@/lib/cloudflare/env";

export interface EmailAllowlistEntry {
  id: string;
  email: string;
  note: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EmailAllowlistInput {
  email: string;
  note?: string | null;
  enabled?: boolean;
}

interface D1EmailAllowlistRow {
  id: string;
  email: string;
  note: string | null;
  enabled: number;
  createdAt: string;
  updatedAt: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function nowIso(): string {
  return new Date().toISOString();
}

function toEntry(row: {
  id: string;
  email: string;
  note: string | null;
  enabled: boolean | number;
  createdAt: Date | string;
  updatedAt: Date | string;
}): EmailAllowlistEntry {
  return {
    id: row.id,
    email: row.email,
    note: row.note,
    enabled: Boolean(row.enabled),
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
  };
}

async function getPrisma() {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

export async function listEmailAllowlist(): Promise<EmailAllowlistEntry[]> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const result = await db
      .prepare(
        'SELECT id, email, note, enabled, createdAt, updatedAt FROM "EmailAllowlist" ORDER BY enabled DESC, updatedAt DESC',
      )
      .all<D1EmailAllowlistRow>();
    return (result.results ?? []).map(toEntry);
  }

  const prisma = await getPrisma();
  const rows = await prisma.emailAllowlist.findMany({
    orderBy: [{ enabled: "desc" }, { updatedAt: "desc" }],
  });
  return rows.map(toEntry);
}

export async function isEmailAllowlisted(email: string): Promise<boolean | null> {
  const normalized = normalizeEmail(email);
  const db = getCloudflareEnv()?.DB;
  if (db) {
    try {
      const row = await db
        .prepare('SELECT enabled FROM "EmailAllowlist" WHERE email = ? LIMIT 1')
        .bind(normalized)
        .first<{ enabled: number }>();
      return Boolean(row?.enabled);
    } catch (err) {
      if (err instanceof Error && err.message.includes("no such table")) return null;
      throw err;
    }
  }

  const prisma = await getPrisma();
  const row = await prisma.emailAllowlist.findUnique({
    where: { email: normalized },
    select: { enabled: true },
  });
  return row?.enabled ?? false;
}

export async function createEmailAllowlistEntry(input: EmailAllowlistInput): Promise<EmailAllowlistEntry> {
  const email = normalizeEmail(input.email);
  const note = input.note?.trim() || null;
  const enabled = input.enabled ?? true;
  const db = getCloudflareEnv()?.DB;

  if (db) {
    const id = crypto.randomUUID();
    const timestamp = nowIso();
    try {
      await db
        .prepare(
          'INSERT INTO "EmailAllowlist" (id, email, note, enabled, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(id, email, note, enabled ? 1 : 0, timestamp, timestamp)
        .run();
    } catch (err) {
      if (err instanceof Error && err.message.toLowerCase().includes("unique")) {
        throw conflict("该邮箱已在白名单中");
      }
      throw err;
    }
    return { id, email, note, enabled, createdAt: timestamp, updatedAt: timestamp };
  }

  const prisma = await getPrisma();
  try {
    const row = await prisma.emailAllowlist.create({
      data: { email, note, enabled },
    });
    return toEntry(row);
  } catch (err) {
    if (err instanceof Error && err.message.includes("Unique constraint")) {
      throw conflict("该邮箱已在白名单中");
    }
    throw err;
  }
}

export async function updateEmailAllowlistEntry(
  id: string,
  input: Partial<EmailAllowlistInput>,
): Promise<EmailAllowlistEntry> {
  const email = input.email === undefined ? undefined : normalizeEmail(input.email);
  const note = input.note === undefined ? undefined : input.note?.trim() || null;
  const db = getCloudflareEnv()?.DB;

  if (db) {
    const existing = await db
      .prepare('SELECT id FROM "EmailAllowlist" WHERE id = ? LIMIT 1')
      .bind(id)
      .first<{ id: string }>();
    if (!existing) throw notFound("allowlist entry");

    const current = await db
      .prepare('SELECT id, email, note, enabled, createdAt, updatedAt FROM "EmailAllowlist" WHERE id = ? LIMIT 1')
      .bind(id)
      .first<D1EmailAllowlistRow>();
    if (!current) throw notFound("allowlist entry");

    const nextEmail = email ?? current.email;
    const nextNote = note === undefined ? current.note : note;
    const nextEnabled = input.enabled ?? Boolean(current.enabled);
    const timestamp = nowIso();
    try {
      await db
        .prepare('UPDATE "EmailAllowlist" SET email = ?, note = ?, enabled = ?, updatedAt = ? WHERE id = ?')
        .bind(nextEmail, nextNote, nextEnabled ? 1 : 0, timestamp, id)
        .run();
    } catch (err) {
      if (err instanceof Error && err.message.toLowerCase().includes("unique")) {
        throw conflict("该邮箱已在白名单中");
      }
      throw err;
    }
    return {
      id,
      email: nextEmail,
      note: nextNote,
      enabled: nextEnabled,
      createdAt: current.createdAt,
      updatedAt: timestamp,
    };
  }

  const prisma = await getPrisma();
  try {
    const row = await prisma.emailAllowlist.update({
      where: { id },
      data: { ...(email !== undefined ? { email } : {}), ...(note !== undefined ? { note } : {}), ...(input.enabled !== undefined ? { enabled: input.enabled } : {}) },
    });
    return toEntry(row);
  } catch (err) {
    if (err instanceof Error && err.message.includes("Record to update not found")) {
      throw notFound("allowlist entry");
    }
    if (err instanceof Error && err.message.includes("Unique constraint")) {
      throw conflict("该邮箱已在白名单中");
    }
    throw err;
  }
}

export async function deleteEmailAllowlistEntry(id: string): Promise<{ deleted: true }> {
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const result = await db.prepare('DELETE FROM "EmailAllowlist" WHERE id = ?').bind(id).run();
    if (!result.meta.changes) throw notFound("allowlist entry");
    return { deleted: true };
  }

  const prisma = await getPrisma();
  try {
    await prisma.emailAllowlist.delete({ where: { id } });
    return { deleted: true };
  } catch (err) {
    if (err instanceof Error && err.message.includes("Record to delete does not exist")) {
      throw notFound("allowlist entry");
    }
    throw err;
  }
}
