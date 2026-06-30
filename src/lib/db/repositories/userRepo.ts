// User repository — fake login (password always 123456).
// The "tenant" is just the username; we create the user on first login.

import { prisma } from "@/lib/db/client";

const FAKE_PASSWORD = "123456";

export interface SessionUser {
  id: string;
  name: string;
  avatar?: string | null;
}

/** Validate login. If user doesn't exist, create them (auto-register). */
export async function loginOrRegister(name: string, password: string): Promise<SessionUser | null> {
  if (password !== FAKE_PASSWORD) return null;
  if (!name.trim()) return null;

  const user = await prisma.user.upsert({
    where: { name: name.trim() },
    update: {},
    create: { name: name.trim() },
  });

  return { id: user.id, name: user.name, avatar: user.avatar };
}

export async function getUserById(id: string): Promise<SessionUser | null> {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) return null;
  return { id: user.id, name: user.name, avatar: user.avatar };
}

export async function getUserByName(name: string): Promise<SessionUser | null> {
  const user = await prisma.user.findUnique({ where: { name } });
  if (!user) return null;
  return { id: user.id, name: user.name, avatar: user.avatar };
}

export async function loginOrRegisterAccessUser(email: string): Promise<SessionUser | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  const user = await prisma.user.upsert({
    where: { name: normalized },
    update: {},
    create: { name: normalized },
  });

  return { id: user.id, name: user.name, avatar: user.avatar };
}
