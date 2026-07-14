import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { getUserById, loginOrRegisterAccessUser, type SessionUser } from "@/lib/db/repositories/userRepo";
import { getCloudflareAccessIdentity } from "@/lib/auth/cloudflareAccess";
import { getCloudflareEnv } from "@/lib/cloudflare/env";

const COOKIE_NAME = "hb_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

function getAuthSecret(): string {
  const secret = getCloudflareEnv()?.AUTH_SECRET ?? process.env.AUTH_SECRET;
  if (!secret && process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET is required in production");
  }
  return secret ?? "hb-agent-dev-session-secret";
}

function signSessionPayload(payload: string): string {
  return createHmac("sha256", getAuthSecret()).update(payload).digest("base64url");
}

function createSessionValue(userId: string): string {
  const payload = Buffer.from(JSON.stringify({ userId, issuedAt: Date.now() }), "utf-8").toString("base64url");
  return `${payload}.${signSessionPayload(payload)}`;
}

function readUserIdFromSessionValue(value: string): string | null {
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return null;

  const expected = signSessionPayload(payload);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as {
      userId?: unknown;
      issuedAt?: unknown;
    };
    if (typeof parsed.userId !== "string") return null;
    if (typeof parsed.issuedAt !== "number") return null;
    if (Date.now() - parsed.issuedAt > SESSION_MAX_AGE * 1000) return null;
    return parsed.userId;
  } catch {
    return null;
  }
}

export async function getSession(): Promise<SessionUser | null> {
  const accessIdentity = await getCloudflareAccessIdentity();
  if (accessIdentity) {
    return loginOrRegisterAccessUser(accessIdentity.email);
  }

  const store = await cookies();
  const raw = store.get(COOKIE_NAME)?.value;
  if (!raw) return null;
  try {
    const userId = readUserIdFromSessionValue(raw);
    if (!userId) return null;
    return await getUserById(userId);
  } catch {
    return null;
  }
}

export async function setSession(userId: string): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, createSessionValue(userId), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export const SESSION_COOKIE = COOKIE_NAME;
