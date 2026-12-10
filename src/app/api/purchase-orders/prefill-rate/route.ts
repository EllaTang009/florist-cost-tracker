import { prisma } from "@/lib/prisma";
import { handleRoute } from "@/lib/api";
import { BASE_CURRENCY } from "@/lib/currency";

// Pre-fills the exchange-rate field: the last-used rate for this currency.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const currency = new URL(request.url).searchParams.get("currency") ?? "";
    if (currency === BASE_CURRENCY) {
      return Response.json({ rate: 1, fixed: true });
    }
    const last = await prisma.purchaseOrder.findFirst({
      where: { currency: currency as never },
      orderBy: [{ orderDate: "desc" }, { id: "desc" }],
      select: { exchangeRateToBase: true },
    });
    return Response.json({ rate: last ? Number(last.exchangeRateToBase) : null, fixed: false });
  });
}
