import { ApiError, handleRoute } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { monthSummary } from "@/lib/reports";

// Dashboard numbers for one month (?month=YYYY-MM, default: current month
// in UTC). Includes the previous month and the % change.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const month = new URL(request.url).searchParams.get("month") ?? new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new ApiError(400, "VALIDATION");
    const summary = await monthSummary(prisma, month);
    return Response.json({ summary });
  });
}
