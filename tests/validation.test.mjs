// Validation schemas: one-name rule (Chinese optional) and the strict
// whole-number conversion-factor rule for countable base units.
import test from "node:test";
import assert from "node:assert/strict";
import {
  itemCreateSchema,
  newItemInputSchema,
  newSupplierInputSchema,
  supplierCreateSchema,
  purchaseOrderInputSchema,
  saleInputSchema,
  wastageInputSchema,
  stocktakeCreateSchema,
} from "../src/lib/validation.ts";

const OK_ITEM = {
  category: "FLOWER",
  baseUnit: "STEM",
};

test("item: Chinese name alone still works", () => {
  const r = itemCreateSchema.safeParse({ ...OK_ITEM, nameZh: "粉玫瑰" });
  assert.equal(r.success, true);
});

test("item: English-only name is now accepted (Chinese optional)", () => {
  const r = itemCreateSchema.safeParse({
    ...OK_ITEM,
    nameEn: "Black Tint Rose",
  });
  assert.equal(r.success, true);
  if (r.success) assert.equal(r.data.nameZh, undefined);
});

test("item: no name at all is rejected", () => {
  const r = itemCreateSchema.safeParse({ ...OK_ITEM });
  assert.equal(r.success, false);
});

test("item: blank-string names count as missing", () => {
  const r = itemCreateSchema.safeParse({ ...OK_ITEM, nameZh: "  ", nameEn: "" });
  assert.equal(r.success, false);
});

test("item: default factor 12.5 into STEM is rejected", () => {
  const r = itemCreateSchema.safeParse({
    ...OK_ITEM,
    nameZh: "玫瑰",
    defaultPurchaseUnit: "BUNCH",
    defaultConversionFactor: 12.5,
  });
  assert.equal(r.success, false);
});

test("item: default factor 20 into STEM passes; 22.86 into METER passes", () => {
  assert.equal(
    itemCreateSchema.safeParse({
      ...OK_ITEM,
      nameZh: "玫瑰",
      defaultPurchaseUnit: "BUNCH",
      defaultConversionFactor: 20,
    }).success,
    true
  );
  assert.equal(
    itemCreateSchema.safeParse({
      category: "SUPPLY",
      baseUnit: "METER",
      nameZh: "缎带",
      defaultPurchaseUnit: "ROLL",
      defaultConversionFactor: 22.86,
    }).success,
    true
  );
});

test("scan new-item draft: one name is enough", () => {
  assert.equal(
    newItemInputSchema.safeParse({
      nameEn: "Lisianthus Premium White",
      category: "FLOWER",
      baseUnit: "STEM",
      alias: "LISIANTHUS PREMIUM WHITE",
    }).success,
    true
  );
  assert.equal(
    newItemInputSchema.safeParse({ category: "FLOWER", baseUnit: "STEM" }).success,
    false
  );
});

function orderPayload(lineExtra) {
  return {
    supplierId: 1,
    orderDate: "2026-12-09",
    source: "AI",
    currency: "USD",
    exchangeRateToBase: 1,
    lines: [
      {
        itemId: null,
        newItem: { nameEn: "Rose Tint Black", category: "FLOWER", baseUnit: "STEM" },
        quantity: 1,
        purchaseUnit: "BUNCH",
        unitPrice: 35.1,
        ...lineExtra,
      },
    ],
  };
}

test("order: fractional factor on a STEM item is rejected with a field path", () => {
  const r = purchaseOrderInputSchema.safeParse(orderPayload({ conversionFactor: 12.5 }));
  assert.equal(r.success, false);
  if (!r.success) {
    const issue = r.error.issues.find((i) => i.message === "factor must be a whole number");
    assert.ok(issue, "expected a whole-number factor issue");
    assert.deepEqual(issue.path, ["lines", 0, "conversionFactor"]);
  }
});

test("order: whole factor 20 passes; METER-based new item keeps decimals", () => {
  assert.equal(purchaseOrderInputSchema.safeParse(orderPayload({ conversionFactor: 20 })).success, true);
  const meter = orderPayload({});
  meter.lines[0].newItem = { nameEn: "Satin Ribbon", category: "SUPPLY", baseUnit: "METER" };
  meter.lines[0].conversionFactor = 22.86;
  assert.equal(purchaseOrderInputSchema.safeParse(meter).success, true);
});

// F-13: the \d{4}-\d{2}-\d{2} shape alone lets impossible dates through
// ("2030-13-45" would crash the database write with a 500).
test("order: impossible calendar dates are rejected", () => {
  for (const bad of ["2030-13-45", "2026-02-30", "2026-00-10", "2026-12-00", "not-a-date"]) {
    const r = purchaseOrderInputSchema.safeParse({ ...orderPayload({}), orderDate: bad });
    assert.equal(r.success, false, `orderDate ${bad} should be rejected`);
  }
  const withRate = orderPayload({});
  withRate.rateDate = "2030-13-01";
  assert.equal(purchaseOrderInputSchema.safeParse(withRate).success, false);
});

test("order: real calendar dates still pass", () => {
  const leap = orderPayload({});
  leap.orderDate = "2028-02-29"; // 2028 is a leap year
  assert.equal(purchaseOrderInputSchema.safeParse(leap).success, true);
  const nonLeap = orderPayload({});
  nonLeap.orderDate = "2026-02-29"; // 2026 is not — must be rejected
  assert.equal(purchaseOrderInputSchema.safeParse(nonLeap).success, false);
});

test("sale: impossible dates and non-positive quantities are rejected", () => {
  const okSale = {
    saleDate: "2026-12-09",
    productId: 1,
    productVariantId: 1,
    quantity: 2,
  };
  assert.equal(saleInputSchema.safeParse(okSale).success, true);
  assert.equal(saleInputSchema.safeParse({ ...okSale, saleDate: "2026-13-01" }).success, false);
  assert.equal(saleInputSchema.safeParse({ ...okSale, quantity: 0 }).success, false);
  assert.equal(saleInputSchema.safeParse({ ...okSale, quantity: -1 }).success, false);
  assert.equal(
    saleInputSchema.safeParse({ ...okSale, lines: [{ itemId: 1, quantity: 0 }] }).success,
    false
  );
});

test("wastage/stocktake: impossible dates and non-positive counts are rejected", () => {
  assert.equal(
    wastageInputSchema.safeParse({ wasteDate: "2026-02-30", itemId: 1, quantity: 1 }).success,
    false
  );
  assert.equal(
    wastageInputSchema.safeParse({ wasteDate: "2026-12-09", itemId: 1, quantity: -2 }).success,
    false
  );
  assert.equal(
    stocktakeCreateSchema.safeParse({
      takeDate: "2026-12-09",
      lines: [{ itemId: 1, countedQty: -1 }],
    }).success,
    false
  );
  // counting 0 is legitimate (nothing left on the shelf)
  assert.equal(
    stocktakeCreateSchema.safeParse({
      takeDate: "2026-12-09",
      lines: [{ itemId: 1, countedQty: 0 }],
    }).success,
    true
  );
});

test("supplier: one name (Chinese or English) is enough", () => {
  assert.equal(
    supplierCreateSchema.safeParse({ name: "深圳玫瑰园", type: "FLOWER_MARKET" }).success,
    true
  );
  assert.equal(
    supplierCreateSchema.safeParse({ name: null, nameEn: "UNITED WHOLESALE FLOWERS", type: "FLOWER_MARKET" })
      .success,
    true
  );
  assert.equal(supplierCreateSchema.safeParse({ name: null, type: "FLOWER_MARKET" }).success, false);
  assert.equal(supplierCreateSchema.safeParse({ name: "  ", type: "FLOWER_MARKET" }).success, false);
});

test("scan new-supplier draft: ASCII name in nameEn alone passes", () => {
  assert.equal(
    newSupplierInputSchema.safeParse({
      name: null,
      nameEn: "UNITED WHOLESALE FLOWERS",
      type: "FLOWER_MARKET",
      platform: null,
    }).success,
    true
  );
  assert.equal(
    newSupplierInputSchema.safeParse({ name: null, nameEn: null, type: "FLOWER_MARKET" }).success,
    false
  );
});
