import { headers } from "next/headers";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { getCloudflareEnv } from "@/lib/cloudflare/env";

interface AccessIdentity {
  email: string;
}

function normalizeTeamDomain(value: string): string {
  return value.replace(/\/+$/, "");
}

export async function getCloudflareAccessIdentity(): Promise<AccessIdentity | null> {
  const env = getCloudflareEnv();
  const headerStore = await headers();
  const jwt = headerStore.get("cf-access-jwt-assertion");
  const teamDomain = env?.CF_ACCESS_TEAM_DOMAIN?.trim();
  const audience = env?.CF_ACCESS_AUD?.trim();

  if (jwt && teamDomain && audience) {
    const issuer = normalizeTeamDomain(teamDomain);
    const jwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    const { payload } = await jwtVerify(jwt, jwks, {
      issuer,
      audience,
    });
    const email = typeof payload.email === "string" ? payload.email : "";
    return email ? { email } : null;
  }

  return null;
}
