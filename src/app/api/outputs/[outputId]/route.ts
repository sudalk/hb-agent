// GET    /api/outputs/:outputId — get a single output
// PATCH  /api/outputs/:outputId — update status (accept/reject) / title

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getOutputById, updateOutput } from "@/lib/db/repositories/outputRepo";
import { OUTPUT_STATUSES } from "@/lib/dsl/constants";
import { handler, parseBody, notFound } from "@/lib/api/response";

const patchSchema = z.object({
  status: z.enum(OUTPUT_STATUSES).optional(),
  title: z.string().optional(),
});

type Params = { params: Promise<{ outputId: string }> };

export async function GET(_req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { outputId } = await ctx.params;
    const output = await getOutputById(outputId);
    if (!output) throw notFound("Output");
    return NextResponse.json({ ok: true, data: output });
  });
}

export async function PATCH(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { outputId } = await ctx.params;
    const existing = await getOutputById(outputId);
    if (!existing) throw notFound("Output");
    const body = await parseBody(req, patchSchema);
    const updated = await updateOutput(outputId, body);
    return NextResponse.json({ ok: true, data: updated });
  });
}
