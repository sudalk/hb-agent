// Prisma client singleton.
// In dev, Next.js reloads modules on every request; without this guard we'd
// instantiate a new Prisma client each time and exhaust the connection pool.

import { PrismaClient as PrismaNodeClient } from "@prisma/client";
import { PrismaClient as PrismaEdgeClient } from "@prisma/client/edge";
import { PrismaD1 } from "@prisma/adapter-d1";
import { getCloudflareEnv } from "@/lib/cloudflare/env";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaNodeClient | undefined;
};

const cloudflareEnv = getCloudflareEnv();

export const prisma =
  cloudflareEnv?.DB
    ? new PrismaEdgeClient({
        adapter: new PrismaD1(cloudflareEnv.DB),
        log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
      })
    : globalForPrisma.prisma ??
      new PrismaNodeClient({
        log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
      });

if (!cloudflareEnv?.DB && process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
