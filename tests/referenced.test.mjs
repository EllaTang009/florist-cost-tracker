// F-13: deleting a record that other records still reference must be
// refused (foreign-key Restrict surfaces as Prisma P2003) and the API
// layer must map that to a friendly 409 REFERENCED — never a 500.
// Creates its own rows and cleans them up afterwards.
import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "./setup.mjs";

const { handleRoute } = await import("../src/lib/api.ts");

const MARK = `referenced-test-${Date.now()}`;
let supplierId;
let orderId;

test("deleting a supplier with orders returns 409 REFERENCED", async () => {
  const supplier = await prisma.supplier.create({
    data: { name: `Referenced Supplier ${MARK}`, type: "FLOWER_MARKET", isActive: true },
  });
  const item = await prisma.item.create({
    data: { nameZh: `被引用物料 ${MARK}`, category: "FLOWER", baseUnit: "STEM", isActive: true },
  });
  supplierId = supplier.id;
  try {
    const order = await prisma.purchaseOrder.create({
      data: {
        supplierId: supplier.id,
        orderDate: new Date("2026-12-01T12:00:00Z"),
        source: "MANUAL",
        currency: "USD",
        exchangeRateToBase: 1,
        totalBase: 10,
        lines: {
          create: [
            {
              itemId: item.id,
              quantity: 2,
              purchaseUnit: "STEM",
              conversionFactor: 1,
              unitPrice: 5,
              baseQuantity: 2,
              lineTotalBase: 10,
            },
          ],
        },
      },
    });
    orderId = order.id;

    // raw delete must hit the FK restriction (P2003)…
    await assert.rejects(
      prisma.supplier.delete({ where: { id: supplier.id } }),
      (err) => err?.code === "P2003",
      "expected Prisma P2003 from the Restrict foreign key"
    );

    // …and handleRoute must turn that into a friendly 409, not a 500
    const res = await handleRoute(() =>
      prisma.supplier.delete({ where: { id: supplier.id } }).then(() => Response.json({ ok: true }))
    );
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.error.code, "REFERENCED");
  } finally {
    if (orderId) await prisma.purchaseOrder.delete({ where: { id: orderId } });
    if (supplierId) await prisma.supplier.delete({ where: { id: supplierId } }).catch(() => undefined);
    await prisma.item.delete({ where: { id: item.id } });
  }
});

test("deleting an unreferenced supplier still works", async () => {
  const supplier = await prisma.supplier.create({
    data: { name: `Lonely Supplier ${MARK}`, type: "FLOWER_MARKET", isActive: true },
  });
  const res = await handleRoute(() =>
    prisma.supplier.delete({ where: { id: supplier.id } }).then(() => Response.json({ ok: true }))
  );
  assert.equal(res.status, 200);
});
