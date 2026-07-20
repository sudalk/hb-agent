import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { handler, notFound, unauthorized } from "@/lib/api/response";
import { deleteImageWorkshopJob, getImageWorkshopJob } from "@/lib/image-workshop/repository";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const { id } = await params;
    const job = await getImageWorkshopJob(id, user.id);
    if (!job) throw notFound("ImageWorkshopJob");
    return NextResponse.json({ ok: true, data: job });
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const { id } = await params;
    const deleted = await deleteImageWorkshopJob(id, user.id);
    if (!deleted) throw notFound("ImageWorkshopJob");
    return NextResponse.json({ ok: true, data: { deleted: true } });
  });
}
