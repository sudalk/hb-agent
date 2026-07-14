// User repository. For the email auth flow, User.name stores normalized email.

import { isEmailAllowed, normalizeEmail } from "@/lib/auth/email";
import { getCloudflareEnv } from "@/lib/cloudflare/env";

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

/** Legacy password login is intentionally disabled after email auth rollout. */
export async function loginOrRegister(name: string, password: string): Promise<SessionUser | null> {
  void name;
  void password;
  return null;
}

export async function loginOrRegisterEmail(email: string): Promise<SessionUser | null> {
  const normalized = normalizeEmail(email);
  if (!normalized || !(await isEmailAllowed(normalized))) return null;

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
  return loginOrRegisterEmail(email);
}
