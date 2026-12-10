import { ApiError, handleRoute } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { monthWindow, spendByCategory } from "@/lib/reports";

// Flowers vs supplies, supply subcategories, and the fees bucket.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const params = new URL(request.url).searchParams;
    const from = params.get("from");
    const to = params.get("to");
    if (!from || !to || !/^\d{4}-\d{2}$/.test(from) || !/^\d{4}-\d{2}$/.test(to) || to < from)
      throw new ApiError(400, "VALIDATION");
    const report = await spendByCategory(prisma, monthWindow(from).start, monthWindow(to).end);
    return Response.json({ report });
  });
}
