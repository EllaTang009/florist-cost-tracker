// Pure purchase-math: unit conversion + currency conversion + rounding.
// Used by BOTH the client (live preview) and the API (authoritative recalc).
// Decimal arithmetic throughout — never floating-point chains.
// No server-only imports here: the client bundle uses it too.
import Decimal from "decimal.js";
import type { Unit } from "@prisma/client";

Decimal.set({ precision: 24, rounding: Decimal.ROUND_HALF_UP });

export const SCALE_MONEY = 2; // amounts: 2 decimals
export const SCALE_COST = 4; // cost per base unit: 4 decimals
export const SCALE_QTY = 3; // quantities: 3 decimals
export const SCALE_FACTOR = 4; // conversion factors: 4 decimals
export const SCALE_RATE = 6; // exchange rates: 6 decimals

const d = (v: number | string | Decimal): Decimal =>
  v instanceof Decimal ? v : new Decimal(v);

export function toDecimal(
  v: number | string | Decimal | null | undefined
): Decimal | null {  if (v === null || v === undefined || v === "") return null;
  try {
    const n = d(v);
    return n.isFinite() ? n : null;
  } catch {
    return null;
  }
}

function round(value: Decimal, scale: number): Decimal {
  return value.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
}

export type LineInput = {
  quantity: number | string | null | undefined;
  purchaseUnit: Unit;
  conversionFactor?: number | string | null;
  unitPrice?: number | string | null;
  lineTotal?: number | string | null;
};

export type LineContext = {
  baseUnit: Unit;
  exchangeRateToBase: number | string | Decimal; // 1 order-currency = X base
};

export type ComputedLine = {
  quantity: Decimal;
  purchaseUnit: Unit;
  conversionFactor: Decimal; // 1 when the purchase unit IS the base unit
  baseQuantity: Decimal; // quantity × factor, 3 decimals
  unitPrice: Decimal; // per purchase unit, 4 decimals (derived from total if needed)
  lineTotal: Decimal; // order currency, 2 decimals
  costPerBaseUnit: Decimal; // order currency per base unit, 4 decimals
  lineTotalBase: Decimal; // base currency, 2 decimals
  costPerBaseUnitBase: Decimal; // base currency per base unit, 4 decimals
};

export type ComputeResult =
  | { ok: true; line: ComputedLine }
  | { ok: false; code: "MISSING_FACTOR" | "INVALID_NUMBER" };

// A factor is needed only when the purchase unit differs from the base unit.
export function needsConversion(purchaseUnit: Unit, baseUnit: Unit): boolean {
  return purchaseUnit !== baseUnit;
}

export function computeLine(input: LineInput, ctx: LineContext): ComputeResult {
  const quantity = toDecimal(input.quantity);
  if (!quantity || quantity.lte(0)) return { ok: false, code: "INVALID_NUMBER" };

  const baseUnit = ctx.baseUnit;
  let conversionFactor: Decimal;
  if (!needsConversion(input.purchaseUnit, baseUnit)) {
    conversionFactor = new Decimal(1);
  } else {
    const f = toDecimal(input.conversionFactor);
    if (!f || f.lte(0)) return { ok: false, code: "MISSING_FACTOR" };
    conversionFactor = round(f, SCALE_FACTOR);
  }

  const baseQuantity = round(quantity.times(conversionFactor), SCALE_QTY);

  const priceIn = toDecimal(input.unitPrice);
  const totalIn = toDecimal(input.lineTotal);
  if (priceIn !== null && priceIn.lte(0)) return { ok: false, code: "INVALID_NUMBER" };
  if (priceIn === null && (totalIn === null || totalIn.lte(0))) {
    return { ok: false, code: "INVALID_NUMBER" };
  }

  // EITHER unitPrice OR lineTotal is given; the other is derived.
  const lineTotal =
    priceIn !== null ? round(quantity.times(priceIn), SCALE_MONEY) : round(totalIn!, SCALE_MONEY);
  const unitPrice =
    priceIn !== null ? round(priceIn, SCALE_COST) : round(totalIn!.dividedBy(quantity), SCALE_COST);

  const costPerBaseUnit = round(lineTotal.dividedBy(baseQuantity), SCALE_COST);

  const rate = toDecimal(ctx.exchangeRateToBase);
  if (!rate || rate.lte(0)) return { ok: false, code: "INVALID_NUMBER" };

  const lineTotalBase = round(lineTotal.times(rate), SCALE_MONEY);
  const costPerBaseUnitBase = round(costPerBaseUnit.times(rate), SCALE_COST);

  return {
    ok: true,
    line: {
      quantity: round(quantity, SCALE_QTY),
      purchaseUnit: input.purchaseUnit,
      conversionFactor,
      baseQuantity,
      unitPrice,
      lineTotal,
      costPerBaseUnit,
      lineTotalBase,
      costPerBaseUnitBase,
    },
  };
}

export type OrderTotalsInput = {
  lines: { lineTotal: Decimal }[];
  deliveryFee: number | string | Decimal | null | undefined;
  otherFee: number | string | Decimal | null | undefined;
  exchangeRateToBase: number | string | Decimal;
};

export type OrderTotals = {
  subtotal: Decimal; // order currency, 2 decimals
  deliveryFee: Decimal; // order currency, 2 decimals
  otherFee: Decimal; // order currency, 2 decimals
  subtotalBase: Decimal; // base currency, 2 decimals
  deliveryFeeBase: Decimal;
  otherFeeBase: Decimal;
  totalBase: Decimal; // subtotalBase + fees base — what reports use
};

export function computeOrderTotals(input: OrderTotalsInput): OrderTotals {
  const rate = toDecimal(input.exchangeRateToBase) ?? new Decimal(1);
  const subtotal = round(
    input.lines.reduce((sum, l) => sum.plus(l.lineTotal), new Decimal(0)),
    SCALE_MONEY
  );
  const deliveryFee = round(toDecimal(input.deliveryFee) ?? new Decimal(0), SCALE_MONEY);
  const otherFee = round(toDecimal(input.otherFee) ?? new Decimal(0), SCALE_MONEY);
  const subtotalBase = round(subtotal.times(rate), SCALE_MONEY);
  const deliveryFeeBase = round(deliveryFee.times(rate), SCALE_MONEY);
  const otherFeeBase = round(otherFee.times(rate), SCALE_MONEY);
  const totalBase = round(subtotalBase.plus(deliveryFeeBase).plus(otherFeeBase), SCALE_MONEY);
  return { subtotal, deliveryFee, otherFee, subtotalBase, deliveryFeeBase, otherFeeBase, totalBase };
}

// Cross-check: does the total printed on the receipt match the computed
// sum (lines + fees)? null = nothing to compare (total unreadable).
export function receiptTotalMismatch(
  receiptTotal: number | string | null | undefined,
  computedTotal: Decimal
): boolean | null {
  const r = toDecimal(receiptTotal);
  if (!r) return null;
  return r.minus(computedTotal).abs().gte(0.01);
}
