// Report correctness against a small KNOWN dataset (created through the
// real service, cleaned up afterwards):
//   Order A — USD, receipt scan, 2030-01-15, delivery 4 + other 1:
//     3 BUNCH x 20 = 60 stems @ 10 (list 12) -> 30.00
//     5 sheets wrapping paper @ 0.50         ->  2.50
//   Order B — CNY @ 0.14, manual, 2030-01-20, shipping 20 CNY -> 2.80 USD:
//     2 BUNCH x 10 = 20 stems @ 50 CNY       -> 100 CNY = 14.00 USD
// Expected month totals: flowers 44.00, supplies 2.50, fees 7.80, total 54.30.
// The far-past month (2030-01) collides with no real data.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { existsSync, statSync } from "node:fs";
import { resolve, join } from "node:path";

try {
  process.loadEnvFile();
} catch {
  // fall back to ambient env
}

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      const base = resolve("src", specifier.slice(2));
      for (const cand of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
        try {
          if (existsSync(cand) && statSync(cand).isFile())
            return next(pathToFileURL(cand).href, context);
        } catch {
          // fall through
        }
      }
    }
    return next(specifier, context);
  },
});

const { createPurchaseOrder } = await import("../src/lib/purchase-service.ts");
const {
  monthSummary,
  spendByItem,
  spendByCategory,
  spendBySupplier,
  trend,
  itemHistory,
  monthWindow,
  shiftMonth,
  monthRange,
} = await import("../src/lib/reports.ts");
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

const MARK = `report-test-${Date.now()}`;
const M = "2030-01";

test("reports compute the known dataset exactly", async () => {
  // ---- fixture ----
  const sUsd = await prisma.supplier.create({
    data: { name: null, nameEn: `US Market ${MARK}`, type: "FLOWER_MARKET", defaultCurrency: "USD", isActive: true },
  });
  const sCny = await prisma.supplier.create({
    data: { name: `测试淘宝店 ${MARK}`, type: "ONLINE_STORE", platform: "Taobao", defaultCurrency: "CNY", isActive: true },
  });
  const sub = await prisma.subcategory.create({
    data: { nameZh: `测试包装纸 ${MARK}`, category: "SUPPLY" },
  });
  const rose = await prisma.item.create({
    data: { nameZh: `测试玫瑰 ${MARK}`, nameEn: "Test Rose", category: "FLOWER", baseUnit: "STEM", isActive: true },
  });
  const paper = await prisma.item.create({
    data: {
      nameZh: `测试包装纸 ${MARK}`,
      category: "SUPPLY",
      baseUnit: "SHEET",
      subcategoryId: sub.id,
      isActive: true,
    },
  });

  try {
    await createPurchaseOrder({
      supplierId: sUsd.id,
      orderDate: "2030-01-15",
      source: "AI",
      currency: "USD",
      exchangeRateToBase: 1,
      deliveryFee: 4,
      otherFee: 1,
      lines: [
        { itemId: rose.id, quantity: 3, purchaseUnit: "BUNCH", conversionFactor: 20, unitPrice: 10, listPrice: 12 },
        { itemId: paper.id, quantity: 5, purchaseUnit: "SHEET", unitPrice: 0.5 },
      ],
    });
    await createPurchaseOrder({
      supplierId: sCny.id,
      orderDate: "2030-01-20",
      source: "MANUAL",
      currency: "CNY",
      exchangeRateToBase: 0.14,
      deliveryFee: 20,
      lines: [{ itemId: rose.id, quantity: 2, purchaseUnit: "BUNCH", conversionFactor: 10, unitPrice: 50 }],
    });

    // ---- dashboard summary ----
    const sum = await monthSummary(prisma, M);
    assert.equal(sum.month.total.toFixed(2), "54.30");
    assert.equal(sum.month.flower.toFixed(2), "44.00");
    assert.equal(sum.month.supply.toFixed(2), "2.50");
    assert.equal(sum.month.fees.toFixed(2), "7.80");
    assert.equal(sum.month.orders, 2);
    assert.equal(sum.month.ordersAI, 1);
    assert.equal(sum.month.ordersManual, 1);
    assert.equal(sum.changePct, null); // empty previous month -> no percentage
    assert.equal(sum.month.topFlowers.length, 1);
    const top = sum.month.topFlowers[0];
    assert.equal(top.spend.toFixed(2), "44.00");
    assert.equal(top.qty.toFixed(1), "80.0");
    assert.equal(top.avg.toFixed(2), "0.55");

    // consistency with the Purchases list: report total == sum of order totals
    const w = monthWindow(M);
    const agg = await prisma.purchaseOrder.aggregate({
      _sum: { totalBase: true },
      where: { orderDate: { gte: new Date(`${w.start}T12:00:00Z`), lt: new Date(`${w.end}T12:00:00Z`) } },
    });
    assert.equal(Number(agg._sum.totalBase).toFixed(2), sum.month.total.toFixed(2));

    // ---- by item ----
    const items = await spendByItem(prisma, w.start, w.end);
    assert.equal(items.length, 2);
    const roseRow = items.find((r) => r.itemId === rose.id);
    assert.equal(roseRow.qty.toFixed(1), "80.0");
    assert.equal(roseRow.spend.toFixed(2), "44.00");
    assert.equal(roseRow.avg.toFixed(2), "0.55");
    assert.equal(roseRow.purchases, 2);
    assert.equal(roseRow.spendCny.toFixed(2), "100.00"); // original CNY
    const paperRow = items.find((r) => r.itemId === paper.id);
    assert.equal(paperRow.qty.toFixed(1), "5.0");
    assert.equal(paperRow.spend.toFixed(2), "2.50");
    assert.equal(paperRow.spendCny.toFixed(2), "0.00");

    const flowersOnly = await spendByItem(prisma, w.start, w.end, { category: "FLOWER" });
    assert.deepEqual(flowersOnly.map((r) => r.itemId), [rose.id]);
    const paperOnly = await spendByItem(prisma, w.start, w.end, { subcategoryId: sub.id });
    assert.deepEqual(paperOnly.map((r) => r.itemId), [paper.id]);

    // ---- by category / subcategory ----
    const cat = await spendByCategory(prisma, w.start, w.end);
    assert.equal(cat.flower.toFixed(2), "44.00");
    assert.equal(cat.supply.toFixed(2), "2.50");
    assert.equal(cat.fees.toFixed(2), "7.80");
    assert.equal(cat.total.toFixed(2), "54.30");
    assert.equal(cat.subcategories.length, 1);
    assert.equal(cat.subcategories[0].id, sub.id);
    assert.equal(cat.subcategories[0].spend.toFixed(2), "2.50");

    // ---- by supplier ----
    const sup = await spendBySupplier(prisma, w.start, w.end);
    assert.equal(sup.length, 2);
    const us = sup.find((r) => r.supplierId === sUsd.id);
    assert.equal(us.spend.toFixed(2), "37.50");
    assert.equal(us.orders, 1);
    assert.equal(us.savings.toFixed(2), "6.00"); // (12-10) x 3 bunches
    assert.equal(us.share.toFixed(1), (37.5 / 54.3 * 100).toFixed(1));
    const cn = sup.find((r) => r.supplierId === sCny.id);
    assert.equal(cn.spend.toFixed(2), "16.80");
    assert.equal(cn.spendCny.toFixed(2), "120.00"); // 100 line + 20 shipping, original CNY
    assert.equal(cn.savings.toFixed(2), "0.00");

    // ---- trend: zero-filled contiguous months ----
    const tr = await trend(prisma, 12, M);
    assert.equal(tr.length, 12);
    assert.equal(tr[0].month, shiftMonth(M, -11));
    assert.equal(tr[tr.length - 1].month, M);
    const emptyMonth = tr.find((r) => r.month === shiftMonth(M, -1));
    assert.equal(emptyMonth.total, 0); // no gaps
    const full = tr[tr.length - 1];
    assert.equal(full.flower.toFixed(2), "44.00");
    assert.equal(full.supply.toFixed(2), "2.50");
    assert.equal(full.fees.toFixed(2), "7.80");
    assert.equal(full.total.toFixed(2), "54.30");

    // ---- per-item cost history ----
    const hist = await itemHistory(prisma, rose.id, 12, M);
    assert.ok(hist);
    assert.equal(hist.item.baseUnit, "STEM");
    assert.equal(hist.months.length, 1);
    assert.equal(hist.months[0].month, M);
    assert.equal(hist.months[0].avg.toFixed(2), "0.55");
    assert.equal(hist.months[0].avgCny.toFixed(2), "5.00"); // 50 CNY / (10 stems/bunch)
    assert.equal(hist.suppliers.length, 2);
    const hUs = hist.suppliers.find((s) => s.supplierId === sUsd.id);
    assert.equal(hUs.qty.toFixed(1), "60.0");
    assert.equal(hUs.avg.toFixed(2), "0.50");
    assert.equal(hUs.avgCny, null); // bought in USD only
    const hCn = hist.suppliers.find((s) => s.supplierId === sCny.id);
    assert.equal(hCn.qty.toFixed(1), "20.0");
    assert.equal(hCn.avg.toFixed(2), "0.70");
    assert.equal(hCn.avgCny.toFixed(2), "5.00");

    // ---- month helpers ----
    assert.deepEqual(monthWindow("2030-12"), { start: "2030-12-01", end: "2031-01-01" });
    assert.equal(shiftMonth("2030-01", -1), "2029-12");
    assert.deepEqual(monthRange("2030-03", 3), ["2030-01", "2030-02", "2030-03"]);
  } finally {
    await prisma.conversionFactor.deleteMany({ where: { itemId: { in: [rose.id, paper.id] } } });
    await prisma.purchaseOrder.deleteMany({ where: { supplierId: { in: [sUsd.id, sCny.id] } } });
    await prisma.item.deleteMany({ where: { id: { in: [rose.id, paper.id] } } });
    await prisma.subcategory.deleteMany({ where: { id: sub.id } });
    await prisma.supplier.deleteMany({ where: { id: { in: [sUsd.id, sCny.id] } } });
    await prisma.$disconnect();
  }
});
