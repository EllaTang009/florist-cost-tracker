// Product (bouquet) + recipe service. Recipes are lines of item + quantity
// in the item's base units. Recipe COST prices each line at the item's
// current weighted average cost (see stock.ts) — the margin shown is
// defaultPrice − recipeCost against the default sale price.
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { itemStockInfo, stockRows } from "@/lib/stock";
import { factorMustBeInteger } from "@/lib/units";
import type { productInputSchema, productUpdateSchema } from "@/lib/validation";
import type { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";

type ProductInput = z.infer<typeof productInputSchema>;
type ProductUpdateInput = z.infer<typeof productUpdateSchema>;

// Map a Prisma product (with lines + photo) to the API DTO: Decimals →
// numbers, photo URL rewritten to /api/photos/<id>/file.
type ProductWithRelations = {
  id: number;
  nameZh: string | null;
  nameEn: string | null;
  defaultPrice: Prisma.Decimal | string | number;
  isActive: boolean;
  photo: { id: number; originalName: string } | null;
  lines: { itemId: number; quantity: Prisma.Decimal | string | number; item: { nameZh: string | null; nameEn: string | null; baseUnit: string } }[];
};

export function toProductDTO(p: ProductWithRelations) {
  return {
    id: p.id,
    nameZh: p.nameZh,
    nameEn: p.nameEn,
    defaultPrice: Number(p.defaultPrice),
    isActive: p.isActive,
    photo: p.photo
      ? { id: p.photo.id, url: `/api/photos/${p.photo.id}/file`, originalName: p.photo.originalName }
      : null,
    lines: p.lines.map((l) => ({
      itemId: l.itemId,
      quantity: Number(l.quantity),
      item: { nameZh: l.item.nameZh, nameEn: l.item.nameEn, baseUnit: l.item.baseUnit },
    })),
  };
}

async function validateLines(lines: { itemId: number; quantity: number }[]) {
  const itemIds = [...new Set(lines.map((l) => l.itemId))];
  const items = await prisma.item.findMany({ where: { id: { in: itemIds } } });
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const line of lines) {
    const item = byId.get(line.itemId);
    if (!item) throw new ApiError(400, "VALIDATION");
    // countable base units hold whole things; meters can be 1.5
    if (factorMustBeInteger(item.baseUnit) && !Number.isInteger(line.quantity)) {
      throw new ApiError(400, "RECIPE_WHOLE", {
        item: item.nameZh ?? item.nameEn ?? String(item.id),
        baseUnit: item.baseUnit,
      });
    }
  }
}

export async function createProduct(input: ProductInput) {
  await validateLines(input.lines);
  return prisma.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        nameZh: input.nameZh || null,
        nameEn: input.nameEn || null,
        defaultPrice: input.defaultPrice.toFixed(2),
        photoId: input.photoId ?? null,
        lines: {
          create: input.lines.map((l) => ({
            itemId: l.itemId,
            quantity: l.quantity.toFixed(3),
          })),
        },
      },
      include: { lines: { include: { item: true } }, photo: true },
    });
    return product;
  });
}

// Full replace of the recipe (simple + auditable via updatedAt); photo and
// flags untouched unless present in the payload.
export async function updateProduct(id: number, input: ProductUpdateInput) {
  if (input.lines) {
    if (input.lines.length === 0) throw new ApiError(400, "VALIDATION");
    await validateLines(input.lines);
  }
  return prisma.$transaction(async (tx) => {
    if (input.lines) {
      await tx.productLine.deleteMany({ where: { productId: id } });
      await tx.productLine.createMany({
        data: input.lines.map((l) => ({
          productId: id,
          itemId: l.itemId,
          quantity: l.quantity.toFixed(3),
        })),
      });
    }
    const product = await tx.product.update({
      where: { id },
      data: {
        ...(input.nameZh !== undefined ? { nameZh: input.nameZh || null } : {}),
        ...(input.nameEn !== undefined ? { nameEn: input.nameEn || null } : {}),
        ...(input.defaultPrice !== undefined
          ? { defaultPrice: input.defaultPrice.toFixed(2) }
          : {}),
        ...(input.photoId !== undefined ? { photoId: input.photoId } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      include: { lines: { include: { item: true } }, photo: true },
    });
    return product;
  });
}

// Recipe cost for many products: Σ line.quantity × avgCost(line.item).
export async function productCostRows(
  prisma: PrismaClient
): Promise<Map<number, { recipeCost: number | null; margin: number | null; marginPct: number | null }>> {
  const products = await prisma.product.findMany({
    include: { lines: true },
  });
  const rows = await stockRows(prisma);
  const avgByItem = new Map(rows.map((r) => [r.itemId, r.avgCost]));
  const out = new Map();
  for (const p of products) {
    let cost = 0;
    let complete = p.lines.length > 0;
    for (const l of p.lines) {
      const avg = avgByItem.get(l.itemId);
      if (avg == null) {
        complete = false; // an ingredient was never purchased — cost unknown
        continue;
      }
      cost += Number(l.quantity) * avg;
    }
    const price = Number(p.defaultPrice);
    const recipeCost = complete ? cost : null;
    const margin = recipeCost != null ? price - recipeCost : null;
    const marginPct =
      recipeCost != null && price > 0 ? ((price - recipeCost) / price) * 100 : null;
    out.set(p.id, { recipeCost, margin, marginPct });
  }
  return out;
}

// Stock impact of a single sale (used for the negative-stock warning):
// stock after = current stock − consumed quantity.
export async function saleStockWarnings(
  prisma: PrismaClient,
  lines: { itemId: number; quantity: number }[]
): Promise<{ itemId: number; name: string; stockAfter: number }[]> {
  const warnings = [];
  for (const line of lines) {
    const info = await itemStockInfo(prisma, line.itemId);
    if (info.stock - line.quantity < 0) {
      const item = await prisma.item.findUnique({ where: { id: line.itemId } });
      warnings.push({
        itemId: line.itemId,
        name: item?.nameZh ?? item?.nameEn ?? String(line.itemId),
        stockAfter: info.stock - line.quantity,
      });
    }
  }
  return warnings;
}
