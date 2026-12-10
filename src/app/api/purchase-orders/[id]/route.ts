import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { purchaseOrderInputSchema } from "@/lib/validation";
import { updatePurchaseOrder } from "@/lib/purchase-service";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const order = await prisma.purchaseOrder.findUnique({
      where: { id: Number(id) },
      include: {
        supplier: true,
        lines: {
          include: { item: { select: { nameZh: true, nameEn: true, baseUnit: true } } },
          orderBy: { id: "asc" },
        },
        receiptFiles: { orderBy: { id: "asc" } },
      },
    });
    if (!order) throw new ApiError(404, "NOT_FOUND");
    return Response.json({ order });
  });
}

export async function PUT(request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const parsed = purchaseOrderInputSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const order = await updatePurchaseOrder(Number(id), parsed.data);
    return Response.json({ order });
  });
}

export async function DELETE(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    await prisma.purchaseOrder.delete({ where: { id: Number(id) } });
    return Response.json({ ok: true });
  });
}
