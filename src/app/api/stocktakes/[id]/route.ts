import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { stocktakeUpdateSchema } from "@/lib/validation";
import { updateStocktake } from "@/lib/stocktake-service";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const take = await prisma.stocktake.findUnique({
      where: { id: Number(id) },
      include: { lines: { include: { item: true }, orderBy: { id: "asc" } }, photos: true },
    });
    if (!take) throw new ApiError(404, "NOT_FOUND");
    return Response.json({
      stocktake: {
        id: take.id,
        takeDate: take.takeDate.toISOString(),
        status: take.status,
        note: take.note,
        confirmedAt: take.confirmedAt ? take.confirmedAt.toISOString() : null,
        photos: take.photos.map((p) => ({
          id: p.id,
          url: `/api/photos/${p.id}/file`,
          originalName: p.originalName,
        })),
        lines: take.lines.map((l) => ({
          id: l.id,
          itemId: l.itemId,
          item: { nameZh: l.item.nameZh, nameEn: l.item.nameEn, baseUnit: l.item.baseUnit },
          bookQty: Number(l.bookQty),
          countedQty: Number(l.countedQty),
          diffQty: Number(l.diffQty),
          costPerUnit: Number(l.costPerUnit),
          costBase: Number(l.costBase),
        })),
      },
    });
  });
}

// PUT /api/stocktakes/[id] — edit counted quantities / photos, and/or
// confirm. Confirming snapshots book stock + costs and applies adjustments.
export async function PUT(request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const parsed = stocktakeUpdateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const stocktake = await updateStocktake(Number(id), parsed.data);
    return Response.json({ stocktake });
  });
}

// Only drafts can be discarded; confirmed counts are history.
export async function DELETE(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const take = await prisma.stocktake.findUnique({ where: { id: Number(id) } });
    if (!take) throw new ApiError(404, "NOT_FOUND");
    if (take.status === "CONFIRMED") throw new ApiError(409, "STOCKTAKE_CONFIRMED");
    await prisma.stocktake.delete({ where: { id: Number(id) } });
    return Response.json({ ok: true });
  });
}
