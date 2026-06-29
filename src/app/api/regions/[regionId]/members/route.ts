// POST   /api/regions/:regionId/members — add members
// DELETE /api/regions/:regionId/members — remove members

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  addRegionMembers,
  getRegionById,
  removeRegionMembers,
} from "@/lib/db/repositories/regionRepo";
import { handler, parseBody, notFound } from "@/lib/api/response";

const membersSchema = z.object({
  objectIds: z.array(z.string()).optional(),
  regionIds: z.array(z.string()).optional(),
});

type Params = { params: Promise<{ regionId: string }> };

export async function POST(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { regionId } = await ctx.params;
    const existing = await getRegionById(regionId);
    if (!existing) throw notFound("Region");
    const body = await parseBody(req, membersSchema);
    const updated = await addRegionMembers(regionId, body);
    return NextResponse.json({ ok: true, data: updated });
  });
}

export async function DELETE(req: NextRequest, ctx: Params) {
  return handler(async () => {
    const { regionId } = await ctx.params;
    const existing = await getRegionById(regionId);
    if (!existing) throw notFound("Region");
    const body = await parseBody(req, membersSchema);
    const updated = await removeRegionMembers(regionId, body);
    return NextResponse.json({ ok: true, data: updated });
  });
}
