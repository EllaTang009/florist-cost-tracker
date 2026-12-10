import { ApiError, handleRoute } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { trend } from "@/lib/reports";

// Monthly totals stacked by flowers / supplies / fees for the last N months
// (?months=6|12, ending at ?endMonth=YYYY-MM, default current). Empty
// months come back as zeros so charts never show gaps.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const params = new URL(request.url).searchParams;
    const months = Number(params.get("months") ?? 12);
    if (months !== 6 && months !== 12) throw new ApiError(400, "VALIDATION");
    const endMonth = params.get("endMonth") ?? new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(endMonth)) throw new ApiError(400, "VALIDATION");
    const rows = await trend(prisma, months, endMonth);
    return Response.json({ rows });
  });
}
