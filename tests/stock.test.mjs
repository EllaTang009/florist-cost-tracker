// Stock / costing correctness against a small KNOWN dataset, created through
// the real services and cleaned up afterwards (far-past month 2030-02
// collides with no real data). Prices are per PURCHASE UNIT:
//
//   Purchase 1 — USD 2030-02-01: 2 BUNCH×20 roses @ $10/bunch → 40 stems, $20
//   Purchase 2 — CNY 2030-02-03 @ 0.14: 2 BUNCH×10 @ ¥50/bunch → 20 stems, $14
//   Purchase 3 — USD 2030-02-05: 4 ROLL×25 m ribbon @ $50/roll → 100 m, $200
//             (→ ribbon avg $2.00/m)   + 100 sheets paper @ $0.50 → $50
//   Product "Test Bouquet" (price 80): 10 roses + 1.5 m ribbon
//   Sale (2030-02-10, qty 2): consumes 20 roses + 3 m ribbon
//   Wastage: 2 m ribbon; Stocktake: paper counted 88 of 100 (−12 → $6 loss)
import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "./setup.mjs";

// dynamic imports — setup.mjs registered the alias hook and pointed
// DATABASE_URL at the test database before these modules load
const { createPurchaseOrder } = await import("../src/lib/purchase-service.ts");
const { createProduct, variantCostRows } = await import("../src/lib/product-service.ts");
const { createSale } = await import("../src/lib/sale-service.ts");
const { createStocktake, updateStocktake } = await import("../src/lib/stocktake-service.ts");
const { itemStockInfo, stockRows } = await import("../src/lib/stock.ts");
const { ApiError } = await import("../src/lib/api.ts");

const MARK = `stock-test-${Date.now()}`;

test("WAC, sale consumption, COGS snapshot, wastage, stocktake", async () => {
  const supplier = await prisma.supplier.create({
    data: { name: `Stock Test Market ${MARK}`, type: "FLOWER_MARKET", defaultCurrency: "USD", isActive: true },
  });
  const cnySupplier = await prisma.supplier.create({
    data: { name: `_stock_cny_${MARK}`, type: "ONLINE_STORE", platform: "Taobao", defaultCurrency: "CNY", isActive: true },
  });
  const rose = await prisma.item.create({
    data: { nameZh: `测试玫瑰 ${MARK}`, nameEn: "Test Rose", category: "FLOWER", baseUnit: "STEM", isActive: true },
  });
  const ribbon = await prisma.item.create({
    data: { nameZh: `测试缎带 ${MARK}`, nameEn: "Test Ribbon", category: "SUPPLY", baseUnit: "METER", isActive: true },
  });
  const paper = await prisma.item.create({
    data: { nameZh: `测试纸 ${MARK}`, nameEn: "Test Paper", category: "SUPPLY", baseUnit: "SHEET", isActive: true },
  });

  let productId = null;
  const saleIds = [];
  let takeId = null;

  try {
    // ---- purchases build the weighted average ----
    await createPurchaseOrder({
      supplierId: supplier.id, orderDate: "2030-02-01", source: "MANUAL", currency: "USD", exchangeRateToBase: 1,
      lines: [{ itemId: rose.id, quantity: 2, purchaseUnit: "BUNCH", conversionFactor: 20, unitPrice: 10 }],
    });
    await createPurchaseOrder({
      supplierId: cnySupplier.id, orderDate: "2030-02-03", source: "MANUAL", currency: "CNY", exchangeRateToBase: 0.14,
      lines: [{ itemId: rose.id, quantity: 2, purchaseUnit: "BUNCH", conversionFactor: 10, unitPrice: 50 }],
    });
    await createPurchaseOrder({
      supplierId: supplier.id, orderDate: "2030-02-05", source: "MANUAL", currency: "USD", exchangeRateToBase: 1,
      lines: [
        { itemId: ribbon.id, quantity: 4, purchaseUnit: "ROLL", conversionFactor: 25, unitPrice: 50 },
        { itemId: paper.id, quantity: 100, purchaseUnit: "SHEET", unitPrice: 0.5 },
      ],
    });

    // WAC: roses (20 + 100 CNY × 0.14) ÷ 60 stems = 34/60 = 0.5667
    let info = await itemStockInfo(prisma, rose.id);
    assert.equal(info.stock, 60);
    assert.ok(Math.abs(info.avgCost - 34 / 60) < 1e-4);
    const ribbonInfo = await itemStockInfo(prisma, ribbon.id);
    assert.equal(ribbonInfo.stock, 100);
    assert.ok(Math.abs(ribbonInfo.avgCost - 2.0) < 1e-6);

    // ---- recipe cost prices at the current average (per variant) ----
    const product = await createProduct({
      nameZh: `测试花束 ${MARK}`, nameEn: "Test Bouquet", defaultPrice: 80,
      lines: [
        { itemId: rose.id, quantity: 10 },
        { itemId: ribbon.id, quantity: 1.5 },
      ],
    });
    productId = product.id;
    const variant = product.variants[0]; // hand-made products get "Standard"
    assert.equal(variant.title, "Standard");
    assert.equal(Number(variant.price), 80);
    assert.equal(variant.lines.length, 2);
    const costs = await variantCostRows(prisma);
    const c = costs.get(variant.id);
    // 10 × 0.566667 (=5.6667) + 1.5 × 2.00 (=3.00) → 8.6667
    assert.ok(Math.abs(c.recipeCost - (10 * (34 / 60) + 1.5 * 2)) < 1e-4);
    assert.ok(Math.abs(c.margin - (80 - c.recipeCost)) < 1e-4);
    assert.ok(Math.abs(c.marginPct - ((80 - c.recipeCost) / 80) * 100) < 1e-6);
    assert.equal(c.missing.length, 0); // every ingredient has a purchase price

    // whole-number rule: 2.5 stems is rejected for STEM items
    await assert.rejects(
      () =>
        createProduct({
          nameZh: `坏配方 ${MARK}`, defaultPrice: 10,
          lines: [{ itemId: rose.id, quantity: 2.5 }],
        }),
      (err) => err instanceof ApiError && err.code === "RECIPE_WHOLE"
    );

    // ---- sale consumes stock and snapshots COGS ----
    const { sale, warnings } = await createSale({
      saleDate: "2030-02-10", productId: product.id, productVariantId: variant.id, quantity: 2, unitPrice: 80,
    });
    saleIds.push(sale.id);
    assert.equal(warnings.length, 0);
    assert.equal(sale.revenue, 160);
    // COGS = 20 roses × 0.566667 + 3 m × 2.00 = 11.3333 + 6 → 17.33
    assert.equal(sale.cogs.toFixed(2), "17.33");
    info = await itemStockInfo(prisma, rose.id);
    assert.equal(info.stock, 40); // 60 − 20

    // later purchase at a very different price must NOT rewrite the snapshot
    await createPurchaseOrder({
      supplierId: supplier.id, orderDate: "2030-02-20", source: "MANUAL", currency: "USD", exchangeRateToBase: 1,
      lines: [{ itemId: rose.id, quantity: 1, purchaseUnit: "BUNCH", conversionFactor: 20, unitPrice: 40 }],
    });
    const saleRow = await prisma.sale.findUnique({ where: { id: sale.id } });
    assert.equal(Number(saleRow.cogs).toFixed(2), "17.33");
    info = await itemStockInfo(prisma, rose.id);
    assert.equal(info.stock, 60); // + 20 stems
    assert.ok(Math.abs(info.avgCost - 74 / 80) < 1e-4); // (34 + 40) / 80 = 0.925

    // ---- negative stock is allowed but warned ----
    const bad = await createSale({
      saleDate: "2030-02-21", productId: product.id, productVariantId: variant.id, quantity: 10, unitPrice: 80,
    });
    assert.equal(bad.warnings.length, 1);
    assert.equal(bad.warnings[0].itemId, rose.id);
    assert.equal(bad.warnings[0].stock, 60 - 100); // −40
    saleIds.push(bad.sale.id);
    // whole-number rule applies to per-sale overrides as well
    await assert.rejects(
      () =>
        createSale({
          saleDate: "2030-02-21", productId: product.id, productVariantId: variant.id, quantity: 1,
          lines: [{ itemId: rose.id, quantity: 10.5 }],
        }),
      (err) => err instanceof ApiError && err.code === "RECIPE_WHOLE"
    );

    // ---- wastage consumes at the current average ----
    const ribbonAvg = (await itemStockInfo(prisma, ribbon.id)).avgCost; // 2.00
    const waste = await prisma.wastage.create({
      data: {
        wasteDate: new Date("2030-02-22T12:00:00Z"),
        itemId: ribbon.id, quantity: "2", reason: "test", costBase: (2 * ribbonAvg).toFixed(2),
      },
    });
    assert.equal(Number(waste.costBase).toFixed(2), "4.00");
    // 100 − 3 (sale) − 15 (bad sale, 1.5 × 10) − 2 wasted
    assert.equal((await itemStockInfo(prisma, ribbon.id)).stock, 80);

    // ---- stocktake: draft → confirm adjusts book stock, prices loss ----
    const draft = await createStocktake({
      takeDate: "2030-02-28",
      lines: [{ itemId: paper.id, countedQty: 88 }],
    });
    takeId = draft.id;
    assert.equal(draft.status, "DRAFT");
    // draft lines carry zero book until confirm time
    assert.equal(Number(draft.lines[0].bookQty), 0);

    const confirmed = await updateStocktake(draft.id, { confirm: true });
    assert.equal(confirmed.status, "CONFIRMED");
    const line = confirmed.lines[0];
    assert.equal(Number(line.bookQty), 100);
    assert.equal(Number(line.diffQty), -12);
    assert.equal(Number(line.costPerUnit).toFixed(2), "0.50");
    assert.equal(Number(line.costBase).toFixed(2), "6.00"); // shortfall × avg
    // book stock corrected by the confirmed diff: 100 − 12
    assert.equal((await itemStockInfo(prisma, paper.id)).stock, 88);

    // confirmed counts are locked
    await assert.rejects(
      () => updateStocktake(draft.id, { note: "nope" }),
      (err) => err instanceof ApiError && err.status === 409
    );

    // stockRows exposes threshold + value columns used by the stock page
    const rows = await stockRows(prisma, {});
    const paperRow = rows.find((r) => r.itemId === paper.id);
    assert.equal(paperRow.stock, 88);
    assert.ok(Math.abs(paperRow.value - 88 * 0.5) < 1e-6);

    // ---- partial recipe cost: unpriced ingredient is named, not "unknown" ----
    const ghost = await prisma.item.create({
      data: { nameZh: `测试未采购 ${MARK}`, nameEn: "Never Purchased", category: "FLOWER", baseUnit: "STEM", isActive: true },
    });
    const partialProduct = await createProduct({
      nameZh: `测试部分成本 ${MARK}`, nameEn: "Partial Bouquet", defaultPrice: 50,
      lines: [
        { itemId: rose.id, quantity: 10 },
        { itemId: ghost.id, quantity: 5 },
      ],
    });
    const partialCosts = await variantCostRows(prisma);
    const pc = partialCosts.get(partialProduct.variants[0].id);
    // the priced ingredient still contributes (partial sum), the unpriced one is listed
    assert.ok(Math.abs(pc.recipeCost - 10 * (74 / 80)) < 1e-4);
    assert.equal(pc.missing.length, 1);
    assert.equal(pc.missing[0].itemId, ghost.id);
    assert.equal(pc.margin, null); // margin on a partial cost would lie
    await prisma.product.delete({ where: { id: partialProduct.id } });
    await prisma.item.delete({ where: { id: ghost.id } });

    // ---- avg-cost provenance: which purchases, last one from whom ----
    const roseRow = rows.find((r) => r.itemId === rose.id);
    assert.equal(roseRow.purchaseCount, 3); // 3 purchase LINES behind the average
    assert.equal(roseRow.lastPurchaseDate, "2030-02-20");
    assert.ok(roseRow.lastSupplierName.startsWith("Stock Test Market")); // most recent order
    const paperProv = rows.find((r) => r.itemId === paper.id);
    assert.equal(paperProv.purchaseCount, 1);
    assert.equal(paperProv.lastPurchaseDate, "2030-02-05");
  } finally {
    // scoped by the rows this test created (never touches seed/user data)
    if (takeId != null) {
      await prisma.stocktakeLine.deleteMany({ where: { stocktakeId: takeId } });
      await prisma.stocktake.deleteMany({ where: { id: takeId } });
    }
    for (const sid of saleIds) {
      await prisma.saleLine.deleteMany({ where: { saleId: sid } });
      await prisma.sale.deleteMany({ where: { id: sid } });
    }
    if (productId != null) {
      await prisma.product.deleteMany({ where: { id: productId } }); // cascades variants + recipe lines
    }
    await prisma.wastage.deleteMany({ where: { itemId: { in: [rose.id, ribbon.id, paper.id] } } });
    await prisma.conversionFactor.deleteMany({ where: { itemId: { in: [rose.id, ribbon.id, paper.id] } } });
    await prisma.purchaseOrder.deleteMany({ where: { supplierId: { in: [supplier.id, cnySupplier.id] } } });
    await prisma.item.deleteMany({ where: { id: { in: [rose.id, ribbon.id, paper.id] } } });
    await prisma.supplier.deleteMany({ where: { id: { in: [supplier.id, cnySupplier.id] } } });
    await prisma.$disconnect();
  }
});
