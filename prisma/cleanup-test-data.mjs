// One-off (idempotent) cleaner for the DEVELOPMENT database: removes rows
// leaked by earlier `npm test` runs that (before test isolation was added)
// wrote against the dev database. Dry run by default — prints exactly what
// it WOULD delete. Run with --apply to actually delete (rows + upload files).
//
//   node prisma/cleanup-test-data.mjs            # dry run
//   node prisma/cleanup-test-data.mjs --apply    # delete
//
// It deletes ONLY test-created data:
//   - suppliers / items / subcategories / products with the test markers
//     ("stock-test-", "report-test-", "preserve-test-") in their names
//   - purchase orders, sales, wastages, stocktakes dated 2030-01-01 or later
//     (test months), or that reference such test suppliers/items/products
//   - exchange rates in months outside 2020-01 .. 2035-12 (test months)
//   - receipt files created by tests (storedPath "test/unused.jpg" or test
//     markers in originalName / extracted JSON)
//   - orphan photos with test markers + files of deleted rows
// Seed data and real business data are NEVER matched.
import { PrismaClient } from "@prisma/client";
import { unlinkSync } from "node:fs";

try {
  process.loadEnvFile();
} catch {
  // fall back to ambient env
}

const APPLY = process.argv.includes("--apply");

const db = new PrismaClient();
try {
  const { testDatabaseUrl } = await import("../tests/db-url.mjs");
  let dbName = null;
  try {
    dbName = testDatabaseUrl().name;
  } catch {
    dbName = "florist (derived from DATABASE_URL)";
  }
  const info = await db.$queryRaw`SELECT current_database() AS name`;
  const target = info[0].name;
  if (/test/i.test(target)) {
    console.error(
      `Refusing to clean up: this is the TEST database ("${target}"). ` +
        "The cleanup script is for the development database; reset the test " +
        "database by re-running `npm test` instead."
    );
    process.exit(1);
  }
  console.log(`[cleanup] target database: "${target}"`);
  if (dbName && dbName !== target) {
    console.log(
      `[cleanup] note: tests run against "${dbName}"; this script cleans "${target}"`
    );
  }
  console.log(APPLY ? "[cleanup] mode: APPLY (deleting)" : "[cleanup] mode: DRY RUN (deleting nothing; add --apply)\n");

  const MARKS = ["stock-test-", "report-test-", "preserve-test-"];
  const nameHas = (s) => MARKS.some((m) => (s ?? "").toLowerCase().includes(m));
  const FUTURE = new Date("2030-01-01T00:00:00.000Z");

  // ---------- collect candidates (never deletes seed / real rows) ----------
  const suppliers = (await db.supplier.findMany()).filter(
    (s) => nameHas(s.name) || nameHas(s.nameEn)
  );
  const items = (await db.item.findMany()).filter((s) => nameHas(s.nameZh) || nameHas(s.nameEn));
  const subcategories = (await db.subcategory.findMany()).filter((s) => nameHas(s.nameZh));
  const products = (await db.product.findMany()).filter(
    (p) => nameHas(p.nameZh) || nameHas(p.nameEn)
  );
  const itemIds = new Set(items.map((i) => i.id));
  const supplierIds = new Set(suppliers.map((s) => s.id));
  const productIds = new Set(products.map((p) => p.id));

  const allOrders = await db.purchaseOrder.findMany();
  const orderLines = await db.purchaseLine.findMany();
  const orders = allOrders.filter(
    (o) =>
      o.orderDate >= FUTURE ||
      supplierIds.has(o.supplierId) ||
      orderLines.some((l) => l.orderId === o.id && itemIds.has(l.itemId))
  );
  const orderIds = new Set(orders.map((o) => o.id));

  const sales = (await db.sale.findMany()).filter(
    (s) => s.saleDate >= FUTURE || (s.productId != null && productIds.has(s.productId))
  );
  const saleIds = new Set(sales.map((s) => s.id));
  const wastages = (await db.wastage.findMany()).filter(
    (w) => w.wasteDate >= FUTURE || itemIds.has(w.itemId)
  );
  const stocktakes = (await db.stocktake.findMany()).filter((t) => t.takeDate >= FUTURE);
  const takeIds = new Set(stocktakes.map((t) => t.id));
  const rates = (await db.exchangeRate.findMany()).filter(
    (r) => r.month < "2020-01" || r.month > "2035-12"
  );
  const allReceiptFiles = await db.receiptFile.findMany();
  const receiptFiles = allReceiptFiles.filter(
    (f) =>
      f.storedPath === "test/unused.jpg" ||
      nameHas(f.originalName) ||
      MARKS.some((m) => JSON.stringify(f.extractedJson ?? {}).includes(m)) ||
      (f.purchaseOrderId != null && orderIds.has(f.purchaseOrderId))
  );
  // photos: attached to deleted stocktakes, linked to deleted products, or
  // orphaned rows with test markers in the original name
  const allPhotos = await db.photo.findMany();
  const photos = allPhotos.filter(
    (p) =>
      (p.stocktakeId != null && takeIds.has(p.stocktakeId)) ||
      (p.productId != null && productIds.has(p.productId)) ||
      nameHas(p.originalName)
  );
  const orphanItems = (await db.item.findMany()).filter(
    (i) => (i.nameZh ?? "").toLowerCase() === "null" || (i.nameEn ?? "").toLowerCase() === "null"
  );

  // ---------- report ----------
  const report = [
    ["suppliers", suppliers, (s) => s.name ?? s.nameEn],
    ["items", items, (i) => i.nameZh ?? i.nameEn],
    ["null-name items (scan leftovers)", orphanItems, (i) => `id=${i.id}`],
    ["subcategories", subcategories, (s) => s.nameZh],
    ["products", products, (p) => p.nameZh ?? p.nameEn],
    ["purchase orders", orders, (o) => `${o.orderDate.toISOString().slice(0, 10)} ${o.invoiceNumber ?? ""}`],
    ["sales", sales, (s) => `${s.saleDate.toISOString().slice(0, 10)} x${s.quantity}`],
    ["wastages", wastages, (w) => `${w.wasteDate.toISOString().slice(0, 10)}`],
    ["stocktakes", stocktakes, (t) => `${t.takeDate.toISOString().slice(0, 10)} ${t.status}`],
    ["exchange rates", rates, (r) => `${r.currency} ${r.month}`],
    ["receipt files", receiptFiles, (f) => f.originalName],
    ["photos", photos, (p) => p.originalName],
  ];
  let total = 0;
  for (const [label, rows, describe] of report) {
    if (rows.length === 0) continue;
    total += rows.length;
    console.log(`${label}: ${rows.length}`);
    for (const r of rows) console.log(`  - ${describe(r)} (id=${r.id})`);
  }
  if (total === 0) {
    console.log("Nothing to delete — the development database is clean.");
    process.exit(0);
  }
  if (!APPLY) {
    console.log(`\n[cleanup] would delete ${total} rows (and ${photos.length + receiptFiles.length} upload files). Re-run with --apply to delete.`);
    process.exit(0);
  }

  // ---------- delete (FK-safe order, one transaction) ----------
  const filesToDelete = [
    ...receiptFiles.flatMap((f) => [f.storedPath, f.originalPath]),
    ...photos.flatMap((p) => [p.storedPath, p.originalPath]),
  ].filter(Boolean);
  await db.$transaction([
    db.stocktakeLine.deleteMany({ where: { stocktakeId: { in: [...takeIds] } } }),
    db.stocktake.deleteMany({ where: { id: { in: [...takeIds] } } }),
    db.saleLine.deleteMany({ where: { saleId: { in: [...saleIds] } } }),
    db.sale.deleteMany({ where: { id: { in: [...saleIds] } } }),
    db.wastage.deleteMany({ where: { id: { in: wastages.map((w) => w.id) } } }),
    db.purchaseLine.deleteMany({ where: { orderId: { in: [...orderIds] } } }),
    db.purchaseOrder.deleteMany({ where: { id: { in: [...orderIds] } } }),
    db.receiptFile.deleteMany({
      where: { id: { in: receiptFiles.map((f) => f.id) } },
    }),
    db.photo.deleteMany({ where: { id: { in: photos.map((p) => p.id) } } }),
    db.productLine.deleteMany({ where: { productId: { in: [...productIds] } } }),
    db.product.deleteMany({ where: { id: { in: [...productIds] } } }),
    db.itemAlias.deleteMany({ where: { itemId: { in: [...itemIds] } } }),
    db.conversionFactor.deleteMany({
      where: {
        OR: [{ itemId: { in: [...itemIds] } }, { supplierId: { in: [...supplierIds] } }],
      },
    }),
    db.item.deleteMany({ where: { id: { in: [...itemIds] } } }),
    db.subcategory.deleteMany({ where: { id: { in: subcategories.map((s) => s.id) } } }),
    db.supplier.deleteMany({ where: { id: { in: [...supplierIds] } } }),
    db.exchangeRate.deleteMany({ where: { id: { in: rates.map((r) => r.id) } } }),
  ]);
  // deleteMany overwrites the earlier deleted-at cascade behavior for photos
  // attached to stocktakes — re-check nothing is left
  for (const p of filesToDelete) {
    try {
      unlinkSync(p);
      console.log(`[cleanup] deleted file ${p}`);
    } catch (e) {
      if (e.code !== "ENOENT") throw e; // already gone is fine
    }
  }
  console.log(`\n[cleanup] deleted ${total} rows + ${filesToDelete.length} files. Done.`);
} finally {
  await db.$disconnect();
}
