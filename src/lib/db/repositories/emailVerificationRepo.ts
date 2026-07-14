import {
  getVerificationExpiresAt,
  getVerificationPurpose,
  hashVerificationCode,
  isSameCodeHash,
  normalizeEmail,
} from "@/lib/auth/email";
import { getCloudflareEnv } from "@/lib/cloudflare/env";

interface VerificationRow {
  id: string;
  email: string;
  codeHash: string;
  purpose: string;
  attempts: number;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

const MAX_ATTEMPTS = 5;
const COOLDOWN_MS = 60 * 1000;

async function getPrisma() {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function toIso(date: Date): string {
  return date.toISOString();
}

function isFresh(createdAt: string | Date): boolean {
  const created = typeof createdAt === "string" ? new Date(createdAt).getTime() : createdAt.getTime();
  return Number.isFinite(created) && Date.now() - created < COOLDOWN_MS;
}

async function getLatestD1Verification(email: string, purpose: string): Promise<VerificationRow | null> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return null;
  const row = await db
    .prepare(
      `SELECT id, email, codeHash, purpose, attempts, expiresAt, consumedAt, createdAt
       FROM "EmailVerification"
       WHERE email = ? AND purpose = ? AND consumedAt IS NULL
       ORDER BY createdAt DESC
       LIMIT 1`,
    )
    .bind(email, purpose)
    .first<VerificationRow>();
  return row ?? null;
}

export async function hasRecentVerification(email: string): Promise<boolean> {
  const normalized = normalizeEmail(email);
  const purpose = getVerificationPurpose();

  if (getCloudflareEnv()?.DB) {
    const latest = await getLatestD1Verification(normalized, purpose);
    return latest ? isFresh(latest.createdAt) : false;
  }

  const prisma = await getPrisma();
  const latest = await prisma.emailVerification.findFirst({
    where: { email: normalized, purpose, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });
  return latest ? isFresh(latest.createdAt) : false;
}

export async function createVerification(email: string, code: string): Promise<void> {
  const normalized = normalizeEmail(email);
  const purpose = getVerificationPurpose();
  const codeHash = hashVerificationCode(normalized, code);
  const expiresAt = getVerificationExpiresAt();

  if (getCloudflareEnv()?.DB) {
    const db = getCloudflareEnv()?.DB;
    if (!db) return;
    await db
      .prepare(
        `INSERT INTO "EmailVerification" (id, email, codeHash, purpose, attempts, expiresAt, createdAt)
         VALUES (?, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(crypto.randomUUID(), normalized, codeHash, purpose, toIso(expiresAt), toIso(new Date()))
      .run();
    return;
  }

  const prisma = await getPrisma();
  await prisma.emailVerification.create({
    data: {
      email: normalized,
      codeHash,
      purpose,
      expiresAt,
    },
  });
}

export type VerificationResult =
  | { ok: true }
  | { ok: false; reason: "missing" | "expired" | "too_many_attempts" | "invalid" };

export async function consumeVerification(email: string, code: string): Promise<VerificationResult> {
  const normalized = normalizeEmail(email);
  const purpose = getVerificationPurpose();
  const expectedHash = hashVerificationCode(normalized, code);

  if (getCloudflareEnv()?.DB) {
    const db = getCloudflareEnv()?.DB;
    if (!db) return { ok: false, reason: "missing" };
    const latest = await getLatestD1Verification(normalized, purpose);
    if (!latest) return { ok: false, reason: "missing" };
    if (new Date(latest.expiresAt).getTime() < Date.now()) return { ok: false, reason: "expired" };
    if (latest.attempts >= MAX_ATTEMPTS) return { ok: false, reason: "too_many_attempts" };

    if (!isSameCodeHash(latest.codeHash, expectedHash)) {
      await db
        .prepare(`UPDATE "EmailVerification" SET attempts = attempts + 1 WHERE id = ?`)
        .bind(latest.id)
        .run();
      return { ok: false, reason: "invalid" };
    }

    await db
      .prepare(`UPDATE "EmailVerification" SET consumedAt = ? WHERE id = ?`)
      .bind(toIso(new Date()), latest.id)
      .run();
    return { ok: true };
  }

  const prisma = await getPrisma();
  const latest = await prisma.emailVerification.findFirst({
    where: { email: normalized, purpose, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!latest) return { ok: false, reason: "missing" };
  if (latest.expiresAt.getTime() < Date.now()) return { ok: false, reason: "expired" };
  if (latest.attempts >= MAX_ATTEMPTS) return { ok: false, reason: "too_many_attempts" };

  if (!isSameCodeHash(latest.codeHash, expectedHash)) {
    await prisma.emailVerification.update({
      where: { id: latest.id },
      data: { attempts: { increment: 1 } },
    });
    return { ok: false, reason: "invalid" };
  }

  await prisma.emailVerification.update({
    where: { id: latest.id },
    data: { consumedAt: new Date() },
  });
  return { ok: true };
}
