// Unit tests for src/lib/purchase-math.ts (pure module, node:test runner).
// Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import {
  computeLine,
  computeOrderTotals,
  needsConversion,
  toDecimal,
  receiptTotalMismatch,
} from "../src/lib/purchase-math.ts";

const CTX_USD = { baseUnit: "STEM", exchangeRateToBase: 1 };

test("bunch-to-stem conversion: 3 bunches x 20 = 60 stems", () => {
  const r = computeLine(
    { quantity: 3, purchaseUnit: "BUNCH", conversionFactor: 20, unitPrice: 32 },
    CTX_USD
  );
  assert.equal(r.ok, true);
  assert.equal(r.line.baseQuantity.toFixed(3), "60.000");
  assert.equal(r.line.lineTotal.toFixed(2), "96.00");
  assert.equal(r.line.costPerBaseUnit.toFixed(4), "1.6000"); // $96 / 60 stems
  assert.equal(r.line.lineTotalBase.toFixed(2), "96.00");
  assert.equal(r.line.costPerBaseUnitBase.toFixed(4), "1.6000");
});

test("real invoice line: 2 bunches x $40.50, 20 stems per bunch", () => {
  // The price is per PURCHASE unit (per bunch), never per stem:
  //   lineTotal      = quantity x unitPrice          = 2 x 40.50 = 81.00
  //   lineTotalBase  = lineTotal x exchangeRate      = 81.00 x 1 = 81.00 (USD, no conversion)
  //   baseQuantity   = quantity x conversionFactor   = 2 x 20    = 40 stems
  //   cost/stem      = lineTotalBase / baseQuantity  = 81.00 / 40 = 2.025 -> shows as $2.03
  const r = computeLine(
    { quantity: 2, purchaseUnit: "BUNCH", conversionFactor: 20, unitPrice: 40.5 },
    CTX_USD
  );
  assert.equal(r.ok, true);
  assert.equal(r.line.lineTotal.toFixed(2), "81.00");
  assert.equal(r.line.baseQuantity.toFixed(3), "40.000");
  assert.equal(r.line.lineTotalBase.toFixed(2), "81.00");
  assert.equal(r.line.costPerBaseUnitBase.toFixed(4), "2.0250");
  assert.equal(r.line.costPerBaseUnitBase.toFixed(2), "2.03"); // display rounding
});

test("unit price only: line total is derived", () => {
  const r = computeLine(
    { quantity: 2.5, purchaseUnit: "BUNCH", conversionFactor: 10, unitPrice: 12.5 },
    CTX_USD
  );
  assert.equal(r.ok, true);
  assert.equal(r.line.lineTotal.toFixed(2), "31.25");
  assert.equal(r.line.unitPrice.toFixed(4), "12.5000");
  assert.equal(r.line.baseQuantity.toFixed(3), "25.000");
  assert.equal(r.line.costPerBaseUnit.toFixed(4), "1.2500");
});

test("line total only: unit price is derived", () => {
  const r = computeLine(
    { quantity: 4, purchaseUnit: "PACK", conversionFactor: 50, lineTotal: 100 },
    { baseUnit: "SHEET", exchangeRateToBase: 0.1405 } // CNY order
  );
  assert.equal(r.ok, true);
  assert.equal(r.line.unitPrice.toFixed(4), "25.0000"); // 100 / 4 packs
  assert.equal(r.line.lineTotal.toFixed(2), "100.00"); // ¥100 stays CNY
  assert.equal(r.line.lineTotalBase.toFixed(2), "14.05"); // ¥100 x 0.1405
  assert.equal(r.line.costPerBaseUnit.toFixed(4), "0.5000"); // ¥100 / 200 sheets
  assert.equal(r.line.costPerBaseUnitBase.toFixed(4), "0.0703"); // $ per sheet
});

test("factor = 1 for base-unit lines, even if a factor was (wrongly) provided", () => {
  const r = computeLine(
    { quantity: 40, purchaseUnit: "SHEET", conversionFactor: 999, unitPrice: 0.35 },
    { baseUnit: "SHEET", exchangeRateToBase: 1 }
  );
  assert.equal(r.ok, true);
  assert.equal(r.line.conversionFactor.toFixed(4), "1.0000");
  assert.equal(r.line.baseQuantity.toFixed(3), "40.000");
});

test("missing factor on a non-base unit is rejected", () => {
  const r = computeLine(
    { quantity: 3, purchaseUnit: "BUNCH", conversionFactor: null, unitPrice: 30 },
    CTX_USD
  );
  assert.equal(r.ok, false);
  assert.equal(r.code, "MISSING_FACTOR");
});

test("rounding: money to 2 decimals, cost per unit to 4, half-up", () => {
  const r = computeLine(
    { quantity: 3, purchaseUnit: "BUNCH", conversionFactor: 10, unitPrice: 1.005 },
    CTX_USD
  );
  assert.equal(r.ok, true);
  assert.equal(r.line.lineTotal.toFixed(2), "3.02"); // 3.015 -> 3.02 (half-up)
  assert.equal(r.line.costPerBaseUnit.toFixed(4), "0.1007"); // 3.02 / 30
  const r2 = computeLine(
    { quantity: 1, purchaseUnit: "BUNCH", conversionFactor: 3, lineTotal: 10 },
    CTX_USD
  );
  assert.equal(r2.line.baseQuantity.toFixed(3), "3.000");
  assert.equal(r2.line.unitPrice.toFixed(4), "10.0000");
  assert.equal(r2.line.costPerBaseUnit.toFixed(4), "3.3333"); // 10 / 3
});

test("currency: CNY line converts to base at the order rate", () => {
  const r = computeLine(
    { quantity: 6, purchaseUnit: "PACK", conversionFactor: 100, unitPrice: 32 }, // ¥192
    { baseUnit: "SHEET", exchangeRateToBase: 0.1405 }
  );
  assert.equal(r.ok, true);
  assert.equal(r.line.lineTotal.toFixed(2), "192.00");
  assert.equal(r.line.lineTotalBase.toFixed(2), "26.98"); // 192 x 0.1405 = 26.976 -> 26.98
  assert.equal(r.line.costPerBaseUnit.toFixed(4), "0.3200"); // ¥0.32 / sheet
  assert.equal(r.line.costPerBaseUnitBase.toFixed(4), "0.0450"); // $0.045 / sheet
});

test("invalid numbers: zero/negative quantity, price or total", () => {
  assert.equal(computeLine({ quantity: 0, purchaseUnit: "BUNCH", conversionFactor: 20, unitPrice: 5 }, CTX_USD).ok, false);
  assert.equal(computeLine({ quantity: -1, purchaseUnit: "BUNCH", conversionFactor: 20, unitPrice: 5 }, CTX_USD).ok, false);
  assert.equal(computeLine({ quantity: 1, purchaseUnit: "BUNCH", conversionFactor: 20, unitPrice: 0 }, CTX_USD).ok, false);
  assert.equal(computeLine({ quantity: 1, purchaseUnit: "BUNCH", conversionFactor: 20, lineTotal: 0 }, CTX_USD).ok, false);
  assert.equal(computeLine({ quantity: 1, purchaseUnit: "BUNCH", conversionFactor: 20 }, CTX_USD).ok, false);
});

test("needsConversion: base unit needs no factor", () => {
  assert.equal(needsConversion("BUNCH", "STEM"), true);
  assert.equal(needsConversion("STEM", "STEM"), false);
  assert.equal(needsConversion("BLOCK", "BLOCK"), false);
});

test("order totals: subtotal + fees, all in base currency", () => {
  const lines = [
    { lineTotal: toDecimal("100.00") },
    { lineTotal: toDecimal("200.50") },
  ];
  const t = computeOrderTotals({
    lines,
    deliveryFee: 12,
    otherFee: 5.5,
    exchangeRateToBase: 0.1405,
  });
  assert.equal(t.subtotal.toFixed(2), "300.50");
  assert.equal(t.deliveryFee.toFixed(2), "12.00");
  assert.equal(t.otherFee.toFixed(2), "5.50");
  assert.equal(t.subtotalBase.toFixed(2), "42.22"); // 300.50 x 0.1405 = 42.22025 -> 42.22
  assert.equal(t.deliveryFeeBase.toFixed(2), "1.69");
  assert.equal(t.otherFeeBase.toFixed(2), "0.77");
  assert.equal(t.totalBase.toFixed(2), "44.68"); // 42.22 + 1.69 + 0.77
});

test("toDecimal rejects garbage but accepts numbers and strings", () => {
  assert.equal(toDecimal("12.5").toFixed(1), "12.5");
  assert.equal(toDecimal(12.5).toFixed(1), "12.5");
  assert.equal(toDecimal(""), null);
  assert.equal(toDecimal("abc"), null);
  assert.equal(toDecimal(null), null);
  assert.equal(toDecimal("Infinity"), null);
});

test("receipt total cross-check: null when unreadable, tolerance one cent", () => {
  const computed = toDecimal(358);
  assert.equal(receiptTotalMismatch(null, computed), null);
  assert.equal(receiptTotalMismatch("", computed), null);
  assert.equal(receiptTotalMismatch("abc", computed), null);
  assert.equal(receiptTotalMismatch(358, computed), false);
  assert.equal(receiptTotalMismatch(358.005, computed), false); // within a cent
  assert.equal(receiptTotalMismatch(361, computed), true);
});
