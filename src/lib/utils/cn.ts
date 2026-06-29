import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merge Tailwind class names with conflict resolution. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** ISO timestamp (UTC) helper. */
export function nowIso(): string {
  return new Date().toISOString();
}

/** Stable, URL-safe ID with a prefix. */
export function makeId(prefix: string, length = 12): string {
  const alphabet =
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let out = "";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return `${prefix}_${out}`;
}

/** JSON-safe parse: returns null on invalid input instead of throwing. */
export function safeJsonParse<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Pretty-print JSON deterministically (sorted keys). */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, Object.keys(value as object).sort());
}
