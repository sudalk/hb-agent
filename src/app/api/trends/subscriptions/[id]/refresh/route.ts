import { getSession } from "@/lib/auth/session";
import { handler, unauthorized } from "@/lib/api/response";
import { refreshTrendSubscription } from "@/lib/trends/repository";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const { id } = await params;
    return refreshTrendSubscription(user.id, id);
  });
}
