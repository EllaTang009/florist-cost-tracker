import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { wastageInputSchema } from "@/lib/validation";
import { itemStockInfo } from "@/lib/stock";

// GET /api/wastage?limit= — recent wastage entries.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const limit = Math.min(Number(new URL(request.url).searchParams.get("limit") ?? 50) || 50, 200);
    const rows = await prisma.wastage.findMany({
      include: { item: { select: { nameZh: true, nameEn: true, baseUnit: true } } },
      orderBy: [{ wasteDate: "desc" }, { id: "desc" }],
      take: limit,
    });
    return Response.json({
      wastages: rows.map((w) => ({
        id: w.id,
        wasteDate: w.wasteDate.toISOString(),
        itemId: w.itemId,
        item: w.item,
        quantity: Number(w.quantity),
        reason: w.reason,
        costBase: Number(w.costBase),
      })),
    });
  });
}

export async function POST(request: Request) {
  return handleRoute(async () => {
    const parsed = wastageInputSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const { wasteDate, itemId, quantity, reason } = parsed.data;
    const { avgCost } = await itemStockInfo(prisma, itemId);
    const cost = (avgCost ?? 0) * quantity; // snapshot at record time
    const wastage = await prisma.wastage.create({
      data: {
        wasteDate: new Date(`${wasteDate}T12:00:00Z`),
        itemId,
        quantity: quantity.toFixed(3),
        reason: reason || null,
        costBase: cost.toFixed(2),
      },
      include: { item: { select: { nameZh: true, nameEn: true, baseUnit: true } } },
    });
    return Response.json(
      {
        wastage: {
          id: wastage.id,
          wasteDate: wastage.wasteDate.toISOString(),
          itemId: wastage.itemId,
          item: wastage.item,
          quantity: Number(wastage.quantity),
          reason: wastage.reason,
          costBase: Number(wastage.costBase),
        },
      },
      { status: 201 }
    );
  });
}
