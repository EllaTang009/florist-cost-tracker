import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import Decimal from "decimal.js";
import { BASE_CURRENCY, isCurrency, type Currency } from "@/lib/currency";
import {
  computeLine,
  computeOrderTotals,
  needsConversion,
} from "@/lib/purchase-math";
import { FLOWER_PURCHASE_UNITS, SUPPLY_PURCHASE_UNITS, factorMustBeInteger } from "@/lib/units";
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
  // Everything — new supplier, new items (+aliases), order, lines, factor
  // memory, receipt links — happens in ONE transaction: a failed confirm
  // leaves no supplier/item/order fragments behind.
  return prisma.$transaction(async (tx) => {
    // Resolve the supplier: existing id, or create the reviewed draft.
    let supplierId = input.supplierId ?? null;
    if (supplierId == null && input.newSupplier) {
      const currency = isCurrency(input.currency) ? input.currency : BASE_CURRENCY;
      const created = await tx.supplier.create({
        data: {
          // CJK receipt names land in the primary (Chinese) field, ASCII
          // ones in nameEn — decided by the review draft, both optional.
          name: input.newSupplier.name || null,
          nameEn: input.newSupplier.nameEn || null,
          type: input.newSupplier.type,
          platform: input.newSupplier.platform || null,
          defaultCurrency: currency,
          isActive: true,
        },
      });
      supplierId = created.id;
    }
    if (supplierId == null) throw new ApiError(400, "VALIDATION");

    const supplier = await tx.supplier.findUnique({ where: { id: supplierId } });
    if (!supplier) throw new ApiError(400, "VALIDATION");

    const currency = isCurrency(input.currency) ? input.currency : BASE_CURRENCY;
    const rate = resolveRate(currency, input.exchangeRateToBase);

    // Load all referenced items once; every line is computed server-side —
    // client math is never trusted.
    const itemIds = [
      ...new Set(input.lines.map((l) => l.itemId).filter((v): v is number => v != null)),
    ];
    const items = await tx.item.findMany({ where: { id: { in: itemIds } } });
    const itemById = new Map(items.map((i) => [i.id, i]));

    const computed: ComputedWithItem[] = [];
    for (const [i, line] of input.lines.entries()) {
      let item = line.itemId != null ? itemById.get(line.itemId) : undefined;

      // Scan flow: unmatched line with a reviewed NEW item draft — create
      // it (and remember the receipt name as an alias) right here.
      if (!item && line.newItem) {
        const draft = line.newItem;
        const created = await tx.item.create({
          data: {
            nameZh: draft.nameZh,
            nameEn: draft.nameEn || null,
            category: draft.category,
            baseUnit: draft.baseUnit,
            isActive: true,
          },
        });
        const alias = (draft.alias ?? line.rawItemName ?? "").trim();
        const aliasLower = alias.toLowerCase();
        const isDuplicateOfName =
          aliasLower === "" ||
          aliasLower === (created.nameZh ?? "").trim().toLowerCase() ||
          aliasLower === (created.nameEn ?? "").trim().toLowerCase();
        if (!isDuplicateOfName) {
          // another item may already own this alias — skip silently
          await tx.itemAlias
            .create({ data: { itemId: created.id, alias, aliasLower } })
            .catch(() => undefined);
        }
        item = created;
        itemById.set(created.id, created);
      }

      if (!item) throw new ApiError(400, "VALIDATION");
      if (!unitsForCategory(item.category).includes(line.purchaseUnit)) {
        throw new ApiError(400, "UNIT_NOT_ALLOWED", {
          item: item.nameZh ?? item.nameEn ?? String(item.id),
          unit: line.purchaseUnit,
        });
      }
      // Whole-number factors for countable base units (10/20/25 stems per
      // bunch — never 12.5). Measurable bases (METER etc.) keep decimals.
      // Lines with a new-item draft are checked in zod (base unit in the
      // payload); this covers lines referencing existing items.
      if (
        line.conversionFactor != null &&
        factorMustBeInteger(item.baseUnit) &&
        !Number.isInteger(line.conversionFactor)
      ) {
        throw new ApiError(400, "FACTOR_INTEGER", {
          item: item.nameZh ?? item.nameEn ?? String(item.id),
          unit: line.purchaseUnit,
          baseUnit: item.baseUnit,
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
      supplierId,
      orderDate: new Date(`${input.orderDate}T12:00:00.000Z`),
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

  // Rate provenance rides with the payload: create always writes it, edit
  // only when the payload carries it (same rule as the invoice number —
  // editing an order elsewhere must not silently rewrite rate history).
  const rateWrite = (forCreate: boolean) => {
    if (forCreate) {
      return {
        rateSource: input.rateSource ?? null,
        rateDate: input.rateDate ? new Date(`${input.rateDate}T12:00:00Z`) : null,
      };
    }
    return {
      ...(input.rateSource !== undefined ? { rateSource: input.rateSource || null } : {}),
      ...(input.rateDate !== undefined
        ? { rateDate: input.rateDate ? new Date(`${input.rateDate}T12:00:00Z`) : null }
        : {}),
    };
  };

  // Edit (orderId set) must NOT touch the scan provenance: source stays
  // what it was, the invoice number survives unless the payload carries a
  // new one, and receipt links are only ever set by the confirm flow.
  const writeData = orderId
    ? {
        ...orderData,
        ...(input.invoiceNumber !== undefined
          ? { invoiceNumber: input.invoiceNumber || null }
          : {}),
        ...rateWrite(false),
      }
    : {
        ...orderData,
        invoiceNumber: input.invoiceNumber || null,
        source: input.source,
        ...rateWrite(true),
      };

  const lineData = computed.map((c, i) => ({
    itemId: c.item.id,
    rawItemName: c.rawItemName,
    rawUnit: c.rawUnit,
    attribute: input.lines[i]?.attribute || null,
    quantity: c.quantity.toFixed(3),
    purchaseUnit: c.purchaseUnit,
    conversionFactor: c.conversionFactor.toFixed(4),
    baseQuantity: c.baseQuantity.toFixed(3),
    unitPrice: c.unitPrice.toFixed(4),
    listPrice: input.lines[i]?.listPrice != null ? new Decimal(input.lines[i].listPrice).toFixed(4) : null,
    lineTotal: c.lineTotal.toFixed(2),
    costPerBaseUnit: c.costPerBaseUnit.toFixed(4),
    lineTotalBase: c.lineTotalBase.toFixed(2),
    costPerBaseUnitBase: c.costPerBaseUnitBase.toFixed(4),
  }));

  const saved = orderId
    ? await tx.purchaseOrder.update({
        where: { id: orderId },
        data: {
          ...writeData,
          lines: { deleteMany: {}, create: lineData },
        },
        include: { lines: true },
      })
    : await tx.purchaseOrder.create({
        data: { ...writeData, lines: { create: lineData } },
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
          supplierId,
          purchaseUnit: c.purchaseUnit,
        },
      },
      update: { factor: c.conversionFactor.toFixed(4) },
      create: {
        itemId: c.item.id,
        supplierId,
        purchaseUnit: c.purchaseUnit,
        factor: c.conversionFactor.toFixed(4),
      },
    });
  }

  // Link the scanned receipt files (scan flow) in the same transaction —
  // files marked REVIEWED point at the confirmed order.
  if (receiptFileIds && receiptFileIds.length > 0) {
    await tx.receiptFile.updateMany({
      where: { id: { in: receiptFileIds }, purchaseOrderId: null },
      data: { purchaseOrderId: saved.id, status: "REVIEWED" },
    });
  }

    return saved;
  });
}

export function createPurchaseOrder(input: OrderInput, receiptFileIds?: number[]) {
  return createOrUpdateOrder(null, input, receiptFileIds);
}

export function updatePurchaseOrder(id: number, input: OrderInput) {
  return createOrUpdateOrder(id, input);
}
