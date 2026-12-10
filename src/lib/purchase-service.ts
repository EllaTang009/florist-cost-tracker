import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { BASE_CURRENCY, isCurrency, type Currency } from "@/lib/currency";
import {
  computeLine,
  computeOrderTotals,
  needsConversion,
} from "@/lib/purchase-math";
import { FLOWER_PURCHASE_UNITS, SUPPLY_PURCHASE_UNITS } from "@/lib/units";
import type { purchaseOrderInputSchema } from "@/lib/validation";
import type { z } from "zod";
import type { Item, Unit } from "@prisma/client";
import type { ComputedLine } from "@/lib/purchase-math";

type OrderInput = z.infer<typeof purchaseOrderInputSchema>;

type ComputedWithItem = ComputedLine & {
  rawItemName: string | null;
  rawUnit: string | null;
  item: Item;
};

// The exchange rate to the base currency is fixed at 1 for base-currency
// orders, regardless of what the client sent.
export function resolveRate(currency: Currency, clientRate: number): number {
  return currency === BASE_CURRENCY ? 1 : clientRate;
}

function unitsForCategory(category: "FLOWER" | "SUPPLY"): Unit[] {
  return category === "FLOWER" ? FLOWER_PURCHASE_UNITS : SUPPLY_PURCHASE_UNITS;
}

async function createOrUpdateOrder(
  orderId: number | null,
  input: OrderInput,
  receiptFileIds?: number[]
) {
  const supplier = await prisma.supplier.findUnique({
    where: { id: input.supplierId },
  });
  if (!supplier) throw new ApiError(400, "VALIDATION");

  const currency = isCurrency(input.currency) ? input.currency : BASE_CURRENCY;
  const rate = resolveRate(currency, input.exchangeRateToBase);

  // Load all referenced items once; every line is computed server-side —
  // client math is never trusted.
  const itemIds = [...new Set(input.lines.map((l) => l.itemId))];
  const items = await prisma.item.findMany({ where: { id: { in: itemIds } } });
  const itemById = new Map(items.map((i) => [i.id, i]));

  const computed: ComputedWithItem[] = [];
  for (const [i, line] of input.lines.entries()) {
    const item = itemById.get(line.itemId);
    if (!item) throw new ApiError(400, "VALIDATION");
    if (!unitsForCategory(item.category).includes(line.purchaseUnit)) {
      throw new ApiError(400, "UNIT_NOT_ALLOWED", {
        item: item.nameZh ?? item.nameEn ?? String(item.id),
        unit: line.purchaseUnit,
      });
    }
    const result = computeLine(line, { baseUnit: item.baseUnit, exchangeRateToBase: rate });
    if (!result.ok) {
      if (result.code === "MISSING_FACTOR") {
        throw new ApiError(400, "MISSING_FACTOR", {
          item: item.nameZh ?? item.nameEn ?? String(item.id),
          unit: line.purchaseUnit,
          line: String(i + 1),
        });
      }
      throw new ApiError(400, "VALIDATION");
    }
    computed.push({
      ...result.line,
      rawItemName: line.rawItemName || null,
      rawUnit: line.rawUnit || null,
      item,
    });
  }

  const totals = computeOrderTotals({
    lines: computed,
    deliveryFee: input.deliveryFee,
    otherFee: input.otherFee,
    exchangeRateToBase: rate,
  });

  const orderData = {
    supplierId: input.supplierId,
    orderDate: new Date(`${input.orderDate}T12:00:00.000Z`),
    source: input.source,
    currency,
    exchangeRateToBase: rate.toFixed(6),
    deliveryFee: totals.deliveryFee.toFixed(2),
    otherFee: totals.otherFee.toFixed(2),
    feesNote: input.feesNote || null,
    note: input.note || null,
    subtotal: totals.subtotal.toFixed(2),
    subtotalBase: totals.subtotalBase.toFixed(2),
    deliveryFeeBase: totals.deliveryFeeBase.toFixed(2),
    otherFeeBase: totals.otherFeeBase.toFixed(2),
    totalBase: totals.totalBase.toFixed(2),
  };

  const lineData = computed.map((c) => ({
    itemId: c.item.id,
    rawItemName: c.rawItemName,
    rawUnit: c.rawUnit,
    quantity: c.quantity.toFixed(3),
    purchaseUnit: c.purchaseUnit,
    conversionFactor: c.conversionFactor.toFixed(4),
    baseQuantity: c.baseQuantity.toFixed(3),
    unitPrice: c.unitPrice.toFixed(4),
    lineTotal: c.lineTotal.toFixed(2),
    costPerBaseUnit: c.costPerBaseUnit.toFixed(4),
    lineTotalBase: c.lineTotalBase.toFixed(2),
    costPerBaseUnitBase: c.costPerBaseUnitBase.toFixed(4),
  }));

  // Persist the order + lines and update the factor memory in one transaction.
  const order = await prisma.$transaction(async (tx) => {
    const saved = orderId
      ? await tx.purchaseOrder.update({
          where: { id: orderId },
          data: {
            ...orderData,
            lines: { deleteMany: {}, create: lineData },
          },
          include: { lines: true },
        })
      : await tx.purchaseOrder.create({
          data: { ...orderData, lines: { create: lineData } },
          include: { lines: true },
        });

    // Factor memory: remember the last-used factor per (item, supplier, unit)
    // so the next order from the same supplier pre-fills it. Base-unit lines
    // carry no conversion information, so they are skipped.
    for (const c of computed) {
      if (!needsConversion(c.purchaseUnit, c.item.baseUnit)) continue;
      await tx.conversionFactor.upsert({
        where: {
          itemId_supplierId_purchaseUnit: {
            itemId: c.item.id,
            supplierId: input.supplierId,
            purchaseUnit: c.purchaseUnit,
          },
        },
        update: { factor: c.conversionFactor.toFixed(4) },
        create: {
          itemId: c.item.id,
          supplierId: input.supplierId,
          purchaseUnit: c.purchaseUnit,
          factor: c.conversionFactor.toFixed(4),
        },
      });
    }

    // Link the scanned receipt files (scan flow) inside the same
    // transaction — files marked REVIEWED point at the confirmed order.
    if (receiptFileIds && receiptFileIds.length > 0) {
      await tx.receiptFile.updateMany({
        where: { id: { in: receiptFileIds }, purchaseOrderId: null },
        data: { purchaseOrderId: saved.id, status: "REVIEWED" },
      });
    }

    return saved;
  });

  return order;
}

export function createPurchaseOrder(input: OrderInput, receiptFileIds?: number[]) {
  return createOrUpdateOrder(null, input, receiptFileIds);
}

export function updatePurchaseOrder(id: number, input: OrderInput) {
  return createOrUpdateOrder(id, input);
}
