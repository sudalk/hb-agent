import { createHash, randomInt, timingSafeEqual } from "crypto";
import { isAdminEmail } from "@/lib/auth/admin";
import { getCloudflareEnv } from "@/lib/cloudflare/env";
import { isEmailAllowlisted } from "@/lib/db/repositories/emailAllowlistRepo";

const DEFAULT_AUTH_FROM = "AI画布 <no-reply@myelephantgo.xyz>";
const DEFAULT_PURPOSE = "login";
const CODE_TTL_MINUTES = 10;
const RESEND_ENDPOINT = "https://api.resend.com/emails";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function readEnv(key: string): string | undefined {
  const cfEnv = getCloudflareEnv();
  return cfEnv?.[key as keyof typeof cfEnv] as string | undefined ?? process.env[key];
}

export function getStaticEmailAllowlist(): string[] {
  const raw = readEnv("AUTH_EMAIL_ALLOWLIST") ?? "";
  return raw
    .split(",")
    .map((item) => normalizeEmail(item))
    .filter(Boolean);
}

export async function isEmailAllowed(email: string): Promise<boolean> {
  const normalized = normalizeEmail(email);
  if (isAdminEmail(normalized)) return true;

  const dbAllowed = await isEmailAllowlisted(normalized);
  if (dbAllowed !== null) return dbAllowed;

  const allowlist = getStaticEmailAllowlist();
  return allowlist.includes(normalized);
}

export function createVerificationCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashVerificationCode(email: string, code: string): string {
  const configured = readEnv("AUTH_SECRET");
  if (!configured && process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET is required in production");
  }
  const secret = configured ?? "hb-agent-dev-auth-secret";
  return createHash("sha256")
    .update(`${normalizeEmail(email)}:${code.trim()}:${secret}`)
    .digest("hex");
}

export function isSameCodeHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function getVerificationExpiresAt(): Date {
  return new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000);
}

export function getVerificationPurpose(): string {
  return DEFAULT_PURPOSE;
}

export async function sendLoginCodeEmail(email: string, code: string): Promise<void> {
  const apiKey = readEnv("RESEND_API_KEY");
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured");
  }

  const from = readEnv("AUTH_EMAIL_FROM") ?? DEFAULT_AUTH_FROM;
  const appName = "AI画布";
  const subject = `${appName} 登录验证码`;
  const text = `你的 ${appName} 登录验证码是：${code}\n\n验证码 ${CODE_TTL_MINUTES} 分钟内有效。若不是你本人操作，请忽略这封邮件。`;
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;line-height:1.6;color:#111827">
      <p>你的 ${appName} 登录验证码是：</p>
      <p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:16px 0">${code}</p>
      <p>验证码 ${CODE_TTL_MINUTES} 分钟内有效。若不是你本人操作，请忽略这封邮件。</p>
    </div>
  `;

  const resp = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [normalizeEmail(email)],
      subject,
      text,
      html,
    }),
  });

  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    throw new Error(`Resend send failed: ${resp.status} ${detail.slice(0, 300)}`);
  }
}
