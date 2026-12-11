// Product (bouquet) + variant + recipe service. A product carries its
// website provenance (Shopify) and one or more VARIANTS (sizes); the recipe
// — lines of item + quantity in the item's base units — lives on the
// variant. Recipe COST prices each line at the item's current weighted
// average cost (see stock.ts); the margin is the variant price minus the
// recipe cost.
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { itemStockInfo, stockRows } from "@/lib/stock";
import { factorMustBeInteger } from "@/lib/units";
import type { productInputSchema, productUpdateSchema } from "@/lib/validation";
import type { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";

type ProductInput = z.infer<typeof productInputSchema>;
type ProductUpdateInput = z.infer<typeof productUpdateSchema>;

const includeAll = {
  variants: {
    include: { lines: { include: { item: true } } },
    orderBy: [{ id: "asc" as const }],
  },
  photo: true,
} satisfies Prisma.ProductInclude;

export type RecipeLine = { itemId: number; quantity: number };

// Map a Prisma product (with variants + lines + photo) to the API DTO:
// Decimals → numbers, photo URL rewritten to /api/photos/<id>/file.
type VariantWithLines = {
  id: number;
  title: string;
  price: Prisma.Decimal | string | number;
  compareAtPrice: Prisma.Decimal | string | number | null;
  available: boolean;
  isActive: boolean;
  shopifyVariantId: string | null;
  lines: { itemId: number; quantity: Prisma.Decimal | string | number; item: { nameZh: string | null; nameEn: string | null; baseUnit: string } }[];
};
type ProductWithRelations = {
  id: number;
  nameZh: string | null;
  nameEn: string | null;
  defaultPrice: Prisma.Decimal | string | number;
  isActive: boolean;
  shopifyId: string | null;
  handle: string | null;
  productUrl: string | null;
  imageUrl: string | null;
  description: string | null;
  lastSyncedAt: Date | null;
  photo: { id: number; originalName: string } | null;
  variants: VariantWithLines[];
};

export function toProductDTO(p: ProductWithRelations) {
  return {
    id: p.id,
    nameZh: p.nameZh,
    nameEn: p.nameEn,
    defaultPrice: Number(p.defaultPrice),
    isActive: p.isActive,
    shopifyId: p.shopifyId,
    handle: p.handle,
    productUrl: p.productUrl,
    imageUrl: p.imageUrl,
    description: p.description,
    lastSyncedAt: p.lastSyncedAt?.toISOString() ?? null,
    photo: p.photo
      ? { id: p.photo.id, url: `/api/photos/${p.photo.id}/file`, originalName: p.photo.originalName }
      : null,
    variants: p.variants.map((v) => ({
      id: v.id,
      title: v.title,
      price: Number(v.price),
      compareAtPrice: v.compareAtPrice != null ? Number(v.compareAtPrice) : null,
      available: v.available,
      isActive: v.isActive,
      shopifyVariantId: v.shopifyVariantId,
      lines: v.lines.map((l) => ({
        itemId: l.itemId,
        quantity: Number(l.quantity),
        item: { nameZh: l.item.nameZh, nameEn: l.item.nameEn, baseUnit: l.item.baseUnit },
      })),
    })),
  };
}

async function validateLines(lines: RecipeLine[]) {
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

// Hand-created products get a single "Standard" variant carrying the price
// and the recipe (the same shape the website sync produces).
export async function createProduct(input: ProductInput) {
  await validateLines(input.lines);
  return prisma.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        nameZh: input.nameZh || null,
        nameEn: input.nameEn || null,
        defaultPrice: input.defaultPrice.toFixed(2),
        photoId: input.photoId ?? null,
        variants: {
          create: {
            title: "Standard",
            price: input.defaultPrice.toFixed(2),
            lines: {
              create: input.lines.map((l) => ({
                itemId: l.itemId,
                quantity: l.quantity.toFixed(3),
              })),
            },
          },
        },
      },
      include: includeAll,
    });
    return product;
  });
}

// Update product-level fields (names, photo, archive flag). For hand-made
// products (no website link) a new default price also moves to their single
// "Standard" variant. Recipes are edited per variant (updateVariantRecipe).
export async function updateProduct(id: number, input: ProductUpdateInput) {
  if (input.lines) {
    if (input.lines.length === 0) throw new ApiError(400, "VALIDATION");
    await validateLines(input.lines);
  }
  return prisma.$transaction(async (tx) => {
    const existing = await tx.product.findUnique({
      where: { id },
      include: { variants: { where: { title: "Standard" } } },
    });
    if (!existing) throw new ApiError(404, "NOT_FOUND");
    if (input.lines) {
      const standard = existing.variants[0];
      if (!standard) throw new ApiError(404, "NOT_FOUND");
      await tx.productLine.deleteMany({ where: { variantId: standard.id } });
      await tx.productLine.createMany({
        data: input.lines.map((l) => ({
          variantId: standard.id,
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
        ...(input.isActive !== undefined
          ? {
              isActive: input.isActive,
              // the owner's archive choice wins over future syncs
              archivedByWebsite: false,
              variants: {
                updateMany: { where: { isActive: !input.isActive }, data: { isActive: input.isActive } },
              },
            }
          : {}),
      },
      include: includeAll,
    });
    // hand-made products: keep the Standard variant price in step
    if (input.defaultPrice !== undefined && !product.shopifyId) {
      const standard = product.variants.find((v) => v.title === "Standard");
      if (standard) {
        await tx.productVariant.update({
          where: { id: standard.id },
          data: { price: input.defaultPrice.toFixed(2), isActive: true },
        });
      }
    }
    return tx.product.findUniqueOrThrow({ where: { id }, include: includeAll });
  });
}

// Replace a variant's recipe (whole-replace; simple + auditable).
export async function updateVariantRecipe(variantId: number, lines: RecipeLine[]) {
  if (lines.length === 0) throw new ApiError(400, "VALIDATION");
  await validateLines(lines);
  return prisma.$transaction(async (tx) => {
    const variant = await tx.productVariant.findUnique({ where: { id: variantId } });
    if (!variant) throw new ApiError(404, "NOT_FOUND");
    await tx.productLine.deleteMany({ where: { variantId } });
    await tx.productLine.createMany({
      data: lines.map((l) => ({
        variantId,
        itemId: l.itemId,
        quantity: l.quantity.toFixed(3),
      })),
    });
    return tx.productVariant.findUniqueOrThrow({
      where: { id: variantId },
      include: { lines: { include: { item: true } } },
    });
  });
}

// Recipe cost for many VARIANTS: Σ line.quantity × avgCost(line.item),
// margin against the variant's own price. The cost is PARTIAL when some
// ingredients were never purchased — `missing` lists those items so the UI
// can show what is still unpriced instead of a bare "unknown".
export type VariantCostRow = {
  recipeCost: number | null; // null when nothing is priced at all
  margin: number | null;
  marginPct: number | null;
  missing: { itemId: number; nameZh: string | null; nameEn: string | null }[];
};

export async function variantCostRows(
  db: PrismaClient
): Promise<Map<number, VariantCostRow>> {
  const variants = await db.productVariant.findMany({
    include: { lines: { include: { item: { select: { nameZh: true, nameEn: true } } } } },
  });
  const rows = await stockRows(db);
  const avgByItem = new Map(rows.map((r) => [r.itemId, r.avgCost]));
  const out = new Map();
  for (const v of variants) {
    let cost = 0;
    const missing: VariantCostRow["missing"] = [];
    for (const l of v.lines) {
      const avg = avgByItem.get(l.itemId);
      if (avg == null) {
        // an ingredient was never purchased — name it in the warning
        missing.push({ itemId: l.itemId, nameZh: l.item.nameZh, nameEn: l.item.nameEn });
        continue;
      }
      cost += Number(l.quantity) * avg;
    }
    const price = Number(v.price);
    const recipeCost = cost > 0 ? cost : null;
    // margin only means something when the cost is complete
    const margin = recipeCost != null && missing.length === 0 ? price - recipeCost : null;
    const marginPct = margin != null && price > 0 ? (margin / price) * 100 : null;
    out.set(v.id, { recipeCost, margin, marginPct, missing });
  }
  return out;
}

// Stock impact of a single sale (used for the negative-stock warning):
// stock after = current stock − consumed quantity.
export async function saleStockWarnings(
  db: PrismaClient,
  lines: RecipeLine[]
): Promise<{ itemId: number; name: string; stockAfter: number }[]> {
  const warnings = [];
  for (const line of lines) {
    const info = await itemStockInfo(db, line.itemId);
    if (info.stock - line.quantity < 0) {
      const item = await db.item.findUnique({ where: { id: line.itemId } });
      warnings.push({
        itemId: line.itemId,
        name: item?.nameZh ?? item?.nameEn ?? String(line.itemId),
        stockAfter: info.stock - line.quantity,
      });
    }
  }
  return warnings;
}
