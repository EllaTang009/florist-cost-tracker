import { ApiError, handleRoute } from "@/lib/api";
import { isCurrency } from "@/lib/currency";
import { getMonthStartRate, monthKeyOf } from "@/lib/fx";
import { prisma } from "@/lib/prisma";

// GET /api/fx?currency=CNY&month=2026-12   (or &orderDate=2026-12-08)
// Official month-start reference rate for a purchase month, cached in the
// database. USD (base currency) always answers rate 1 without a lookup.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const params = new URL(request.url).searchParams;
    const currency = params.get("currency") ?? "";
    if (!isCurrency(currency)) throw new ApiError(400, "VALIDATION");

    const orderDate = params.get("orderDate"); // YYYY-MM-DD
    const monthParam = params.get("month"); // YYYY-MM
    const month = monthParam ?? (orderDate && /^\d{4}-\d{2}-\d{2}$/.test(orderDate) ? monthKeyOf(orderDate) : "");
    if (!/^\d{4}-\d{2}$/.test(month)) throw new ApiError(400, "VALIDATION");

    const info = await getMonthStartRate(prisma, currency, month);
    return Response.json({ ...info, month, currency });
  });
}
