import { getSession } from "@/lib/auth/session";
import { handler, unauthorized } from "@/lib/api/response";
import { listTrendQueries } from "@/lib/trends/repository";

export async function GET() {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    return listTrendQueries(user.id);
  });
}
