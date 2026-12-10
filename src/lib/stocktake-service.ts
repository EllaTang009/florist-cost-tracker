// Stocktake service: draft → confirm. Book quantities are snapshotted at
// CONFIRM time (the moment they become history); each line stores the
// difference and the shortfall cost at the then-current average cost.
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { itemStockInfo } from "@/lib/stock";
import type { stocktakeCreateSchema, stocktakeUpdateSchema } from "@/lib/validation";
import type { z } from "zod";

type CreateInput = z.infer<typeof stocktakeCreateSchema>;
type UpdateInput = z.infer<typeof stocktakeUpdateSchema>;

const round2 = (v: number) => Number(v.toFixed(2));
const round4 = (v: number) => Number(v.toFixed(4));

export async function createStocktake(input: CreateInput) {
  // DRAFT: store the owner's counted quantities; book/diff/cost are frozen
  // at confirm (the book can still move while the count is open).
  return prisma.stocktake.create({
    data: {
      takeDate: new Date(`${input.takeDate}T12:00:00Z`),
      note: input.note || null,
      ...(input.photoIds
        ? { photos: { connect: input.photoIds.map((id) => ({ id })) } }
        : {}),
      lines: {
        create: input.lines.map((l) => ({
          itemId: l.itemId,
          countedQty: l.countedQty.toFixed(3),
          bookQty: "0",
          diffQty: "0",
          costPerUnit: "0",
          costBase: "0",
        })),
      },
    },
    include: { lines: { include: { item: true } }, photos: true },
  });
}

export async function updateStocktake(id: number, input: UpdateInput) {
  const take = await prisma.stocktake.findUnique({ where: { id }, include: { lines: true } });
  if (!take) throw new ApiError(404, "NOT_FOUND");
  if (take.status === "CONFIRMED") throw new ApiError(409, "STOCKTAKE_CONFIRMED");

  const confirming = input.confirm === true;
  // Book quantities are computed at confirm time; line edits re-freeze them
  // so a saved draft shows current numbers on reopen.
  const computeBook = confirming || input.lines != null;

  const countedByItem = new Map(
    (input.lines ?? take.lines.map((l) => ({ itemId: l.itemId, countedQty: Number(l.countedQty) }))).map(
      (l) => [l.itemId, l.countedQty]
    )
  );

  const itemIds = [...countedByItem.keys()];
  const infos = new Map<number, { stock: number; avgCost: number | null }>();
  for (const itemId of itemIds) {
    infos.set(itemId, await itemStockInfo(prisma, itemId));
  }

  return prisma.$transaction(async (tx) => {
    await tx.stocktakeLine.deleteMany({ where: { stocktakeId: id } });
    for (const [itemId, counted] of countedByItem) {
      const info = infos.get(itemId)!;
      const book = computeBook ? info.stock : 0;
      const diff = counted - book;
      const perUnit = info.avgCost ?? 0;
      const shortfall = diff < 0 ? -diff * perUnit : 0;
      await tx.stocktakeLine.create({
        data: {
          stocktakeId: id,
          itemId,
          bookQty: book.toFixed(3),
          countedQty: counted.toFixed(3),
          diffQty: diff.toFixed(3),
          costPerUnit: round4(perUnit).toFixed(4),
          costBase: round2(shortfall).toFixed(2),
        },
      });
    }
    const updated = await tx.stocktake.update({
      where: { id },
      data: {
        ...(input.note !== undefined ? { note: input.note || null } : {}),
        ...(input.photoIds ? { photos: { set: input.photoIds.map((pid) => ({ id: pid })) } } : {}),
        ...(confirming ? { status: "CONFIRMED", confirmedAt: new Date() } : {}),
      },
      include: { lines: { include: { item: true } }, photos: true },
    });
    return updated;
  });
}
