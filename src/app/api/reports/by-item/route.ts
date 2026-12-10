import { ApiError, handleRoute } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { monthWindow, spendByItem } from "@/lib/reports";

// Spend per item (?from=YYYY-MM&to=YYYY-MM, inclusive range; optional
// category / subcategoryId filters).
export async function GET(request: Request) {
  return handleRoute(async () => {
    const params = new URL(request.url).searchParams;
    const from = params.get("from");
    const to = params.get("to");
    if (!from || !to || !/^\d{4}-\d{2}$/.test(from) || !/^\d{4}-\d{2}$/.test(to) || to < from)
      throw new ApiError(400, "VALIDATION");
    const category = params.get("category");
    const subcategoryId = params.get("subcategoryId");
    const rows = await spendByItem(prisma, monthWindow(from).start, monthWindow(to).end, {
      category: category === "FLOWER" || category === "SUPPLY" ? category : undefined,
      subcategoryId: subcategoryId ? Number(subcategoryId) : undefined,
    });
    return Response.json({ rows });
  });
}
