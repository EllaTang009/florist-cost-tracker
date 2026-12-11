// Sale recording: consume stock per VARIANT recipe line (with optional
// per-sale adjustments) and snapshot the cost of goods — the COGS of a past
// sale never moves when later purchases change the average cost.
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { itemStockInfo } from "@/lib/stock";
import { factorMustBeInteger } from "@/lib/units";
import type { saleInputSchema } from "@/lib/validation";
import type { Prisma } from "@prisma/client";
import type { z } from "zod";

type SaleInput = z.infer<typeof saleInputSchema>;

const round2 = (v: number) => Number(v.toFixed(2));
const round4 = (v: number) => Number(v.toFixed(4));

// Prisma sale row → API DTO (Decimals → numbers).
type SaleWithRelations = {
  id: number;
  saleDate: Date;
  productId: number;
  product: { nameZh: string | null; nameEn: string | null };
  productVariantId: number;
  variant: { id: number; title: string };
  quantity: Prisma.Decimal | string | number;
  unitPrice: Prisma.Decimal | string | number;
  revenue: Prisma.Decimal | string | number;
  cogs: Prisma.Decimal | string | number;
  note: string | null;
  lines: {
    itemId: number;
    quantity: Prisma.Decimal | string | number;
    costPerUnit: Prisma.Decimal | string | number;
    costBase: Prisma.Decimal | string | number;
    item: { nameZh: string | null; nameEn: string | null; baseUnit: string };
  }[];
};

export function toSaleDTO(s: SaleWithRelations) {
  return {
    id: s.id,
    saleDate: s.saleDate.toISOString(),
    productId: s.productId,
    productVariantId: s.productVariantId,
    product: s.product,
    variant: s.variant,
    quantity: Number(s.quantity),
    unitPrice: Number(s.unitPrice),
    revenue: Number(s.revenue),
    cogs: Number(s.cogs),
    note: s.note,
    lines: s.lines.map((l) => ({
      itemId: l.itemId,
      quantity: Number(l.quantity),
      costPerUnit: Number(l.costPerUnit),
      costBase: Number(l.costBase),
      item: { nameZh: l.item.nameZh, nameEn: l.item.nameEn, baseUnit: l.item.baseUnit },
    })),
  };
}

const saleInclude = {
  lines: { include: { item: true }, orderBy: { id: "asc" as const } },
  product: { select: { nameZh: true, nameEn: true } },
  variant: { select: { id: true, title: true } },
} satisfies Prisma.SaleInclude;

export async function createSale(input: SaleInput) {
  const variant = await prisma.productVariant.findUnique({
    where: { id: input.productVariantId },
    include: { lines: { include: { item: true } }, product: { select: { id: true, nameZh: true, nameEn: true, defaultPrice: true } } },
  });
  if (!variant || variant.productId !== input.productId) throw new ApiError(400, "VALIDATION");
  const product = variant.product;

  // Consumed quantities: the payload's per-sale overrides, or the straight
  // recipe scaled by the sale quantity.
  let consumed: { itemId: number; quantity: number }[];
  if (input.lines) {
    consumed = input.lines;
  } else {
    consumed = variant.lines.map((l) => ({
      itemId: l.itemId,
      quantity: Number(l.quantity) * input.quantity,
    }));
  }
  if (consumed.length === 0) throw new ApiError(400, "VALIDATION");

  // Whole numbers for countable base units (2.5 stems is not a thing).
  for (const line of consumed) {
    const item =
      variant.lines.find((l) => l.itemId === line.itemId)?.item ??
      (await prisma.item.findUnique({ where: { id: line.itemId } }));
    if (!item) throw new ApiError(400, "VALIDATION");
    if (factorMustBeInteger(item.baseUnit) && !Number.isInteger(line.quantity)) {
      throw new ApiError(400, "RECIPE_WHOLE", {
        item: item.nameZh ?? item.nameEn ?? String(item.id),
        baseUnit: item.baseUnit,
      });
    }
  }

  // COGS snapshot at the CURRENT weighted average cost per item.
  let cogs = 0;
  const lineData = [];
  for (const line of consumed) {
    const { avgCost } = await itemStockInfo(prisma, line.itemId);
    const costPerUnit = avgCost ?? 0;
    const costBase = round2(line.quantity * costPerUnit);
    cogs += line.quantity * costPerUnit;
    lineData.push({
      itemId: line.itemId,
      quantity: line.quantity.toFixed(3),
      costPerUnit: round4(costPerUnit).toFixed(4),
      costBase: costBase.toFixed(2),
    });
  }
  cogs = round2(cogs);

  const unitPrice = input.unitPrice ?? Number(variant.price);
  const revenue = round2(input.quantity * unitPrice);

  const [sale] = await prisma.$transaction([
    prisma.sale.create({
      data: {
        saleDate: new Date(`${input.saleDate}T12:00:00Z`),
        productId: product.id,
        productVariantId: variant.id,
        quantity: input.quantity.toFixed(3),
        unitPrice: unitPrice.toFixed(2),
        revenue: revenue.toFixed(2),
        cogs: cogs.toFixed(2),
        note: input.note || null,
        lines: { create: lineData },
      },
      include: saleInclude,
    }),
  ]);

  // Non-blocking negative-stock warnings (usually a missing purchase).
  const warnings = [];
  for (const line of consumed) {
    const { stock } = await itemStockInfo(prisma, line.itemId);
    if (stock < 0) {
      const item = await prisma.item.findUnique({ where: { id: line.itemId } });
      warnings.push({
        itemId: line.itemId,
        name: item?.nameZh ?? item?.nameEn ?? String(line.itemId),
        stock,
      });
    }
  }

  return { sale: toSaleDTO(sale), warnings };
}
