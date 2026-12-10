import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { purchaseOrderInputSchema } from "@/lib/validation";
import { createPurchaseOrder } from "@/lib/purchase-service";

export async function GET(request: Request) {
  return handleRoute(async () => {
    const params = new URL(request.url).searchParams;
    const month = params.get("month"); // YYYY-MM
    const supplierId = params.get("supplierId");
    const itemId = params.get("itemId");

    let monthRange;
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split("-").map(Number);
      monthRange = {
        gte: new Date(Date.UTC(y, m - 1, 1)),
        lt: new Date(Date.UTC(y, m, 1)),
      };
    }

    const orders = await prisma.purchaseOrder.findMany({
      where: {
        ...(monthRange ? { orderDate: monthRange } : {}),
        ...(supplierId ? { supplierId: Number(supplierId) } : {}),
        ...(itemId ? { lines: { some: { itemId: Number(itemId) } } } : {}),
      },
      include: {
        supplier: true,
        _count: { select: { lines: true } },
      },
      orderBy: [{ orderDate: "desc" }, { id: "desc" }],
    });
    return Response.json({ orders });
  });
}

export async function POST(request: Request) {
  return handleRoute(async () => {
    const parsed = purchaseOrderInputSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const order = await createPurchaseOrder(parsed.data);
    return Response.json({ order }, { status: 201 });
  });
}
