import { ApiError, handleRoute } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { monthWindow, spendBySupplier } from "@/lib/reports";

// Spend, share, order count and list-price savings per supplier.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const params = new URL(request.url).searchParams;
    const from = params.get("from");
    const to = params.get("to");
    if (!from || !to || !/^\d{4}-\d{2}$/.test(from) || !/^\d{4}-\d{2}$/.test(to) || to < from)
      throw new ApiError(400, "VALIDATION");
    const rows = await spendBySupplier(prisma, monthWindow(from).start, monthWindow(to).end);
    return Response.json({ rows });
  });
}
