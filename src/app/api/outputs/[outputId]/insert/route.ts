// POST /api/outputs/:outputId/insert — insert an output into the canvas

import { NextResponse, type NextRequest } from "next/server";
import { handler, parseBody } from "@/lib/api/response";
import { insertSchema, insertOutputIntoCanvas } from "@/lib/outputs/insert";
import { getOutputById } from "@/lib/db/repositories/outputRepo";
import { updateAgentRun } from "@/lib/db/repositories/agentRunRepo";

type Params = { params: Promise<{ outputId: string }> };

export async function POST(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { outputId } = await ctx.params;
    const body = await parseBody(req, insertSchema);
    const result = await insertOutputIntoCanvas(outputId, body);

    // Mark the agent run as succeeded (it was awaiting_confirmation)
    const output = await getOutputById(outputId);
    if (output?.agent_run_id) {
      await updateAgentRun(output.agent_run_id, {
        status: "succeeded",
        finishedAt: new Date().toISOString(),
      });
    }

    return NextResponse.json({ ok: true, data: result });
  });
}
