// Output repository.

import { prisma } from "@/lib/db/client";
import { parseOutput, serializeOutput } from "@/lib/dsl/serializer";
import type { Output, OutputStatus } from "@/lib/dsl/types";

export async function createOutputRecord(out: Output): Promise<Output> {
  const data = serializeOutput(out);
  // Output.agentRunId has a unique constraint — Output is 1-1 with AgentRun.
  // Creating the Output automatically links it back to the AgentRun via the
  // reverse relation (AgentRun.output). No explicit update on AgentRun needed.
  const row = await prisma.output.create({ data });
  return parseOutput(row);
}

export async function getOutputById(id: string): Promise<Output | null> {
  const row = await prisma.output.findUnique({ where: { id } });
  return row ? parseOutput(row) : null;
}

export async function listOutputsByCanvas(canvasId: string, status?: OutputStatus): Promise<Output[]> {
  const rows = await prisma.output.findMany({
    where: status ? { canvasId, status } : { canvasId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(parseOutput);
}

export async function updateOutput(
  id: string,
  patch: {
    status?: OutputStatus;
    title?: string;
    content?: Output["content"];
    parentOutputId?: string | null;
    relationsGenerated?: string[];
  },
): Promise<Output | null> {
  const data: Record<string, unknown> = {};
  if (patch.status !== undefined) data.status = patch.status;
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.content !== undefined) data.content = JSON.stringify(patch.content);
  if (patch.parentOutputId !== undefined) data.parentOutputId = patch.parentOutputId;
  if (patch.relationsGenerated !== undefined) {
    data.relationsGenerated = JSON.stringify(patch.relationsGenerated);
  }

  const row = await prisma.output.update({ where: { id }, data });
  return parseOutput(row);
}

export async function deleteOutput(id: string): Promise<void> {
  await prisma.output.delete({ where: { id } });
}
