import { getCloudflareEnv } from "@/lib/cloudflare/env";

const DEFAULT_ADMIN_EMAILS = ["likuai2026@proton.me"];

function normalize(email: string): string {
  return email.trim().toLowerCase();
}

function readEnv(key: string): string | undefined {
  const cfEnv = getCloudflareEnv();
  return cfEnv?.[key as keyof typeof cfEnv] as string | undefined ?? process.env[key];
}

export function getAdminEmails(): string[] {
  const configured = (readEnv("AUTH_ADMIN_EMAILS") ?? "")
    .split(",")
    .map(normalize)
    .filter(Boolean);

  return Array.from(new Set([...DEFAULT_ADMIN_EMAILS, ...configured]));
}

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return getAdminEmails().includes(normalize(email));
}
