import { z } from "zod";
import { isAdminEmail } from "@/lib/auth/admin";
import { getSession } from "@/lib/auth/session";
import { forbidden, handler, unauthorized } from "@/lib/api/response";
import { getOperationDashboard } from "@/lib/db/repositories/operationLogRepo";

const querySchema = z.object({
  period: z.enum(["24h", "7d", "30d"]).default("24h"),
  status: z.enum(["success", "failed"]).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  limit: z.coerce.number().int().min(20).max(200).default(80),
});

export async function GET(req: Request) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized();
    if (!isAdminEmail(user.name)) throw forbidden("只有管理员可以查看操作记录");
    const url = new URL(req.url);
    const query = querySchema.parse(Object.fromEntries(url.searchParams));
    return getOperationDashboard(query);
  });
}
