import { getSession } from "@/lib/auth/session";
import { handler, unauthorized } from "@/lib/api/response";
import { deleteTrendSubscription } from "@/lib/trends/repository";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const { id } = await params;
    await deleteTrendSubscription(user.id, id);
    return { ok: true };
  });
}
