// User repository — fake login (password always 123456).
// The "tenant" is just the username; we create the user on first login.

import { getCloudflareEnv } from "@/lib/cloudflare/env";

const FAKE_PASSWORD = "123456";

export interface SessionUser {
  id: string;
  name: string;
  avatar?: string | null;
}

interface UserRow {
  id: string;
  name: string;
  avatar: string | null;
}

async function getPrisma() {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

async function getD1UserByName(name: string): Promise<SessionUser | null> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return null;

  const row = await db
    .prepare('SELECT id, name, avatar FROM "User" WHERE name = ? LIMIT 1')
    .bind(name)
    .first<UserRow>();
  return row ? { id: row.id, name: row.name, avatar: row.avatar } : null;
}

async function getD1UserById(id: string): Promise<SessionUser | null> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return null;

  const row = await db
    .prepare('SELECT id, name, avatar FROM "User" WHERE id = ? LIMIT 1')
    .bind(id)
    .first<UserRow>();
  return row ? { id: row.id, name: row.name, avatar: row.avatar } : null;
}

async function loginOrRegisterD1User(name: string): Promise<SessionUser | null> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return null;

  const normalized = name.trim();
  const existing = await getD1UserByName(normalized);
  if (existing) return existing;

  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO "User" (id, name) VALUES (?, ?)')
    .bind(id, normalized)
    .run();

  return { id, name: normalized, avatar: null };
}

/** Validate login. If user doesn't exist, create them (auto-register). */
export async function loginOrRegister(name: string, password: string): Promise<SessionUser | null> {
  if (password !== FAKE_PASSWORD) return null;
  if (!name.trim()) return null;

  if (getCloudflareEnv()?.DB) {
    return loginOrRegisterD1User(name);
  }

  const prisma = await getPrisma();
  const user = await prisma.user.upsert({
    where: { name: name.trim() },
    update: {},
    create: { name: name.trim() },
  });

  return { id: user.id, name: user.name, avatar: user.avatar };
}

export async function getUserById(id: string): Promise<SessionUser | null> {
  if (getCloudflareEnv()?.DB) {
    return getD1UserById(id);
  }

  const prisma = await getPrisma();
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) return null;
  return { id: user.id, name: user.name, avatar: user.avatar };
}

export async function getUserByName(name: string): Promise<SessionUser | null> {
  if (getCloudflareEnv()?.DB) {
    return getD1UserByName(name);
  }

  const prisma = await getPrisma();
  const user = await prisma.user.findUnique({ where: { name } });
  if (!user) return null;
  return { id: user.id, name: user.name, avatar: user.avatar };
}

export async function loginOrRegisterAccessUser(email: string): Promise<SessionUser | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  if (getCloudflareEnv()?.DB) {
    return loginOrRegisterD1User(normalized);
  }

  const prisma = await getPrisma();
  const user = await prisma.user.upsert({
    where: { name: normalized },
    update: {},
    create: { name: normalized },
  });

  return { id: user.id, name: user.name, avatar: user.avatar };
}
