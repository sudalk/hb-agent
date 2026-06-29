// AgentRun repository.

import { prisma } from "@/lib/db/client";
import {
  parseAgentRun,
  serializeAgentRunFields,
} from "@/lib/dsl/serializer";
import type { AgentContextSummary, AgentRun, AgentUnderstanding, RunProgressEntry, RunStep, ExecutionPlan } from "@/lib/dsl/types";

export async function createAgentRunRecord(input: {
  id: string;
  canvasId: string;
  agentId: string;
  selectionId: string;
  annotationId?: string;
}): Promise<AgentRun> {
  const row = await prisma.agentRun.create({
    data: {
      id: input.id,
      canvasId: input.canvasId,
      agentId: input.agentId,
      selectionId: input.selectionId,
      annotationId: input.annotationId ?? null,
      status: "pending",
    },
    include: { output: true },
  });
  return parseAgentRun(row);
}

export async function getAgentRunById(id: string): Promise<AgentRun | null> {
  const row = await prisma.agentRun.findUnique({
    where: { id },
    include: { output: true },
  });
  return row ? parseAgentRun(row) : null;
}

export async function listAgentRunsByCanvas(canvasId: string): Promise<AgentRun[]> {
  const rows = await prisma.agentRun.findMany({
    where: { canvasId },
    orderBy: { createdAt: "desc" },
    include: { output: true },
  });
  return rows.map(parseAgentRun);
}

export async function updateAgentRun(
  id: string,
  patch: {
    understanding?: AgentUnderstanding;
    contextSummary?: AgentContextSummary;
    progress?: RunProgressEntry[];
    steps?: RunStep[];
    plan?: ExecutionPlan;
    status?: AgentRun["status"];
    error?: string | null;
    startedAt?: string;
    finishedAt?: string;
    annotationId?: string;
  },
): Promise<AgentRun | null> {
  const data = serializeAgentRunFields({ id, ...patch });
  const row = await prisma.agentRun.update({
    where: { id },
    data,
    include: { output: true },
  });
  return parseAgentRun(row);
}

/**
 * Note: AgentRun.outputId is a virtual field backed by Output.agentRunId.
 * To "attach" an output, just create the Output with agentRunId set — the
 * relation resolves automatically. This helper is a no-op kept for symmetry.
 */
export async function attachOutputToRun(_runId: string, _outputId: string): Promise<void> {
  // No-op: FK lives on Output.agentRunId, not on AgentRun.
}

/**
 * Delete an agent run + its output (cascade).
 * Also cleans up any objects/relations created from that output.
 */
export async function deleteAgentRunRecord(id: string): Promise<void> {
  // 1. Find the output (if any) and delete objects created from it
  const run = await prisma.agentRun.findUnique({
    where: { id },
    include: { output: true },
  });
  if (!run) return;

  if (run.output) {
    // Delete objects whose metadata references this output
    const objects = await prisma.canvasObject.findMany({
      where: {
        canvasId: run.canvasId,
        metadata: { contains: run.output.id },
      },
      select: { id: true },
    });
    const objIds = objects.map((o) => o.id);

    if (objIds.length > 0) {
      // Delete relations referencing these objects
      await prisma.relation.deleteMany({
        where: {
          OR: [
            { fromObjectId: { in: objIds } },
            { toObjectId: { in: objIds } },
          ],
        },
      });
      await prisma.canvasObject.deleteMany({
        where: { id: { in: objIds } },
      });
    }

    // Delete the output itself
    await prisma.output.delete({ where: { id: run.output.id } });
  }

  // 2. Delete the run
  await prisma.agentRun.delete({ where: { id } });
}
