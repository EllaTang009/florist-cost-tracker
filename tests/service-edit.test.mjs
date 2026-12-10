// Edit-preservation rules, exercised against the real database through the
// real service: editing an order must never change its scan provenance —
// source, invoice number (unless the payload edits it) and the receipt
// file link. Creates its own rows and cleans them up afterwards.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { existsSync, statSync } from "node:fs";
import { resolve, join } from "node:path";

// Node does not load .env by itself; the service needs DATABASE_URL.
try {
  process.loadEnvFile();
} catch {
  // no .env — Prisma will fall back to the ambient environment
}

// Resolve the app's "@/..." alias to src/**/xxx.ts for node --test.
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

// dynamic import — the hook must be registered first
const { createPurchaseOrder, updatePurchaseOrder } = await import(
  "../src/lib/purchase-service.ts"
);
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

const MARK = `preserve-test-${Date.now()}`;
let orderId;

test("editing an order never changes source, invoice number or receipt link", async () => {
  // fixture rows
  const supplier = await prisma.supplier.create({
    data: { name: null, nameEn: `Preserve Supplier ${MARK}`, type: "FLOWER_MARKET", isActive: true },
  });
  const item = await prisma.item.create({
    data: { nameZh: null, nameEn: `Preserve Item ${MARK}`, category: "FLOWER", baseUnit: "STEM", isActive: true },
  });
  const file = await prisma.receiptFile.create({
    data: {
      storedPath: "test/unused.jpg",
      originalName: "receipt.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 1,
      extractedJson: { invoiceNumber: `${MARK}-INV-1` },
    },
  });
  try {
    // confirm flow: source = AI, invoice number, receipt file link
    const created = await createPurchaseOrder(
      {
        supplierId: supplier.id,
        orderDate: "2026-12-10",
        source: "AI",
        currency: "USD",
        exchangeRateToBase: 1,
        rateSource: "auto",
        rateDate: "2026-12-01",
        invoiceNumber: `${MARK}-INV-1`,
        deliveryFee: 0,
        otherFee: 0,
        lines: [
          {
            itemId: item.id,
            quantity: 2,
            purchaseUnit: "STEM",
            unitPrice: 3.5,
          },
        ],
      },
      [file.id]
    );
    orderId = created.id;
    assert.equal(created.source, "AI");
    assert.equal(created.invoiceNumber, `${MARK}-INV-1`);
    // rate provenance rides with the create payload
    assert.equal(created.rateSource, "auto");
    assert.equal(created.rateDate.toISOString().slice(0, 10), "2026-12-01");

    const linked = await prisma.receiptFile.findUnique({ where: { id: file.id } });
    assert.equal(linked.purchaseOrderId, orderId);
    assert.equal(linked.status, "REVIEWED");

    // edit WITHOUT invoice/source in the payload (like the manual form) —
    // provenance must survive untouched
    const edited = await updatePurchaseOrder(orderId, {
      supplierId: supplier.id,
      orderDate: "2026-12-11",
      currency: "USD",
      exchangeRateToBase: 1,
      deliveryFee: 0,
      otherFee: 0,
      note: "edited",
      lines: [
        {
          itemId: item.id,
          quantity: 3,
          purchaseUnit: "STEM",
          unitPrice: 3.5,
        },
      ],
    });
    assert.equal(edited.source, "AI", "source must survive an edit");
    assert.equal(edited.invoiceNumber, `${MARK}-INV-1`, "invoice must survive an edit");
    assert.equal(edited.rateSource, "auto", "rate source must survive an edit");
    assert.equal(edited.rateDate.toISOString().slice(0, 10), "2026-12-01", "rate date must survive an edit");
    assert.equal(edited.orderDate.toISOString().slice(0, 10), "2026-12-11");
    assert.equal(edited.note, "edited");
    assert.equal(edited.lines[0].quantity.toFixed(3), "3.000");
    const stillLinked = await prisma.receiptFile.findUnique({ where: { id: file.id } });
    assert.equal(stillLinked.purchaseOrderId, orderId);

    // edit WITH an invoice number — the user changed the field, so it updates
    const renamed = await updatePurchaseOrder(orderId, {
      supplierId: supplier.id,
      orderDate: "2026-12-11",
      currency: "USD",
      exchangeRateToBase: 1,
      invoiceNumber: `${MARK}-INV-2`,
      deliveryFee: 0,
      otherFee: 0,
      lines: [
        { itemId: item.id, quantity: 3, purchaseUnit: "STEM", unitPrice: 3.5 },
      ],
    });
    assert.equal(renamed.source, "AI");
    assert.equal(renamed.invoiceNumber, `${MARK}-INV-2`);

    // manual rate override: the owner typed their own rate — stored as
    // manual with no rate date, replacing the auto provenance
    const overridden = await updatePurchaseOrder(orderId, {
      supplierId: supplier.id,
      orderDate: "2026-12-11",
      currency: "USD",
      exchangeRateToBase: 1,
      rateSource: "manual",
      rateDate: null,
      deliveryFee: 0,
      otherFee: 0,
      lines: [{ itemId: item.id, quantity: 3, purchaseUnit: "STEM", unitPrice: 3.5 }],
    });
    assert.equal(overridden.rateSource, "manual");
    assert.equal(overridden.rateDate, null);
  } finally {
    // cleanup (order cascades lines + receipt files)
    await prisma.conversionFactor.deleteMany({ where: { itemId: item.id } });
    await prisma.purchaseOrder.deleteMany({ where: { id: orderId } });
    await prisma.receiptFile.deleteMany({ where: { id: file.id } });
    await prisma.item.delete({ where: { id: item.id } });
    await prisma.supplier.delete({ where: { id: supplier.id } });
    await prisma.$disconnect();
  }
});
