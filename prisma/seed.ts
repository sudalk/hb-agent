// Seed script: populates the database with built-in agent profiles.
// Run with: pnpm prisma:seed

import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { BUILT_IN_AGENTS } from "@/lib/agents/profiles";
import { serializeAgentProfile } from "@/lib/dsl/serializer";
import { createCanvasRecord } from "@/lib/db/repositories/canvasRepo";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding agent profiles...");

  for (const agent of BUILT_IN_AGENTS) {
    const { id: _id, ...data } = serializeAgentProfile(agent);
    const row = await prisma.agentProfile.upsert({
      where: { role: agent.role },
      create: { id: agent.id, ...data },
      update: data,
    });
    console.log(`  ✓ ${row.name} (${row.role})`);
  }

  // Create a demo canvas if none exists
  const existing = await prisma.canvas.findUnique({ where: { id: "demo" } });
  if (!existing) {
    console.log("Creating demo canvas...");
    // We can't use createCanvasRecord because it generates a random id; we want
    // a deterministic 'demo' id for the dev workflow.
    await prisma.canvas.create({
      data: {
        id: "demo",
        title: "Demo Workspace",
        ownerId: "user_local",
        version: 1,
        metadata: "{}",
      },
    });
    console.log("  ✓ demo canvas created");
  } else {
    console.log("Demo canvas already exists");
  }

  console.log("Seed complete.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
