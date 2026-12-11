import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { saleInputSchema } from "@/lib/validation";
import { createSale, toSaleDTO } from "@/lib/sale-service";

// GET /api/sales?limit= — recent sales, newest first.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const limit = Math.min(Number(new URL(request.url).searchParams.get("limit") ?? 100) || 100, 500);
    const sales = await prisma.sale.findMany({
      include: {
        product: { select: { nameZh: true, nameEn: true } },
        variant: { select: { id: true, title: true } },
        lines: { include: { item: true }, orderBy: { id: "asc" } },
      },
      orderBy: [{ saleDate: "desc" }, { id: "desc" }],
      take: limit,
    });
    return Response.json({ sales: sales.map(toSaleDTO) });
  });
}

export async function POST(request: Request) {
  return handleRoute(async () => {
    const parsed = saleInputSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const { sale, warnings } = await createSale(parsed.data);
    return Response.json({ sale, warnings }, { status: 201 });
  });
}
