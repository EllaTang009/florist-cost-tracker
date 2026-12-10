// One-off data fix (idempotent): add the floralTape line to the existing
// sfSupply 2026-10-26 purchase order (matches the updated seed ORDERS) and
// recompute that order's totals; then clear the Phase 5 demo rows so the
// seed regenerates sales/wastage/stocktake with a correct tape WAC.
// Safe to re-run: every step checks before it writes.
import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();

async function main() {
  const supplier = await p.supplier.findFirst({ where: { nameEn: "SF Floral Supply Co." } });
  const tape = await p.item.findFirst({ where: { nameEn: "Floral Tape", category: "SUPPLY" } });
  if (!supplier || !tape) throw new Error("supplier/tape item not found");

  const order = await p.purchaseOrder.findFirst({
    where: { supplierId: supplier.id, orderDate: new Date("2026-10-26T12:00:00Z"), currency: "USD" },
    include: { lines: true },
  });
  if (!order) throw new Error("sfSupply 2026-10-26 order not found");

  const hasTape = order.lines.some((l) => l.itemId === tape.id);
  if (!hasTape) {
    // line math identical to the seed: 20 pieces × $1.20, USD (rate 1)
    await p.purchaseLine.create({
      data: {
        orderId: order.id,
        itemId: tape.id,
        rawItemName: "Floral Tape",
        rawUnit: "piece",
        quantity: "20",
        purchaseUnit: "PIECE",
        conversionFactor: "1",
        baseQuantity: "20",
        unitPrice: "1.20",
        lineTotal: "24.00",
        costPerBaseUnit: "1.20",
        lineTotalBase: "24.00",
        costPerBaseUnitBase: "1.20",
      },
    });
    // recompute order totals from all lines (USD: base == local)
    const lines = await p.purchaseLine.findMany({ where: { orderId: order.id } });
    const subtotal = lines.reduce((s, l) => s + Number(l.lineTotal), 0);
    const subtotalBase = lines.reduce((s, l) => s + Number(l.lineTotalBase), 0);
    const fees = Number(order.deliveryFeeBase) + Number(order.otherFeeBase);
    await p.purchaseOrder.update({
      where: { id: order.id },
      data: {
        subtotal: subtotal.toFixed(2),
        subtotalBase: subtotalBase.toFixed(2),
        totalBase: (subtotalBase + fees).toFixed(2),
      },
    });
    console.log("tape line added to order", order.id, "totals updated");
  } else {
    console.log("tape line already present — skipped");
  }

  // clear phase-5 demo data (children first)
  await p.stocktakeLine.deleteMany({});
  await p.stocktake.deleteMany({});
  await p.saleLine.deleteMany({});
  await p.sale.deleteMany({});
  await p.wastage.deleteMany({});
  console.log("phase-5 demo rows cleared (products kept)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => p.$disconnect());
