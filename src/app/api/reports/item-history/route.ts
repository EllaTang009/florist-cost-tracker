import { ApiError, handleRoute } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { itemHistory } from "@/lib/reports";

// Cost-per-base-unit history for one item (?itemId=&months=12, ending at
// ?endMonth=YYYY-MM): monthly averages plus a per-supplier breakdown.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const params = new URL(request.url).searchParams;
    const itemId = Number(params.get("itemId"));
    if (!Number.isInteger(itemId) || itemId <= 0) throw new ApiError(400, "VALIDATION");
    const months = Number(params.get("months") ?? 12);
    if (months !== 6 && months !== 12) throw new ApiError(400, "VALIDATION");
    const endMonth = params.get("endMonth") ?? new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(endMonth)) throw new ApiError(400, "VALIDATION");
    const report = await itemHistory(prisma, itemId, months, endMonth);
    if (!report) throw new ApiError(404, "NOT_FOUND");
    return Response.json({ report });
  });
}
