// Simple session using HTTP-only cookie.
// Stores user_id as a signed-ish cookie value.
// For the fake-login MVP we just store the user id base64-encoded.

import { cookies } from "next/headers";
import { getUserById, loginOrRegisterAccessUser, type SessionUser } from "@/lib/db/repositories/userRepo";
import { getCloudflareAccessIdentity } from "@/lib/auth/cloudflareAccess";

const COOKIE_NAME = "hb_session";

export async function getSession(): Promise<SessionUser | null> {
  const accessIdentity = await getCloudflareAccessIdentity();
  if (accessIdentity) {
    return loginOrRegisterAccessUser(accessIdentity.email);
  }

  const store = await cookies();
  const raw = store.get(COOKIE_NAME)?.value;
  if (!raw) return null;
  try {
    const userId = Buffer.from(raw, "base64").toString("utf-8");
    return await getUserById(userId);
  } catch {
    return null;
  }
}

export async function setSession(userId: string): Promise<void> {
  const store = await cookies();
  const encoded = Buffer.from(userId, "utf-8").toString("base64");
  store.set(COOKIE_NAME, encoded, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
}

export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export const SESSION_COOKIE = COOKIE_NAME;
