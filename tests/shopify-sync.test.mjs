// Website (Shopify) catalog sync against the TEST database. The HTTP layer
// is injected (fetchImpl) and serves a small saved fixture of products.json
// (paged like the real API) — no network, no real shop. Covers: mapping
// (multi-variant, single "Default Title" variant, Chinese "｜" title),
// selection-only import, idempotent re-sync, "New on website", archiving
// products that disappear, and price updates that never touch past sales.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prisma } from "./setup.mjs";

const { syncWebsiteProducts, listNewOnWebsite, htmlToText, splitTitle } = await import(
  "../src/lib/shopify.ts"
);
const { updateVariantRecipe } = await import("../src/lib/product-service.ts");

const FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/shop-products.json", import.meta.url), "utf8"));

// fetchImpl serving /products.json with ?limit=&page= from a mutable list;
// tests pass pageLimit=2 to syncWebsiteProducts so pagination is exercised
function mkFetcher(products) {
  return async (url) => {
    const u = new URL(url);
    if (!u.pathname.endsWith("/products.json")) throw new Error("unexpected url " + url);
    const limit = Number(u.searchParams.get("limit") ?? 250);
    const page = Number(u.searchParams.get("page") ?? 1);
    const slice = products.slice((page - 1) * limit, page * limit);
    return {
      ok: true,
      json: async () => ({ products: slice }),
    };
  };
}

const MARK = `shop-sync-${Date.now()}`;
const created = { productIds: [], itemId: null };

// fixture titles are shared names — prefix-mark them so cleanup is scoped
function catalog() {
  return structuredClone(FIXTURE).map((p) => ({
    ...p,
    id: Number(p.id),
    // "…｜粉霞玫瑰" → the Chinese part carries the marker
    title: p.title.includes("｜") ? `${p.title}${MARK}` : `${p.title} ${MARK}`,
  }));
}

test.after(async () => {
  if (created.productIds.length > 0) {
    await prisma.sale.deleteMany({ where: { productId: { in: created.productIds } } }); // cascades sale lines
    await prisma.product.deleteMany({ where: { id: { in: created.productIds } } }); // cascades variants/lines
  }
  await prisma.seenWebsiteProduct.deleteMany({});
  if (created.itemId != null) {
    await prisma.item.deleteMany({ where: { id: created.itemId } });
  }
  await prisma.$disconnect();
});

test("mapping: titles, description, variants", async () => {
  assert.deepEqual(splitTitle("Blush Serenity｜粉霞玫瑰"), { nameEn: "Blush Serenity", nameZh: "粉霞玫瑰" });
  assert.deepEqual(splitTitle("English only"), { nameEn: "English only", nameZh: null });
  // the part after ｜ that has no CJK stays in the English name; a CJK
  // parenthetical in the English part becomes the Chinese name
  assert.deepEqual(splitTitle("Sarah Peony Bloom（莎拉芍药）｜May Limited"), {
    nameEn: "Sarah Peony Bloom May Limited",
    nameZh: "莎拉芍药",
  });
  assert.equal(htmlToText("<p>Fresh <b>roses</b> &amp; peonies</p>"), "Fresh roses & peonies");
  // pricing model line: 2 bunches × $40.50, 20 stems/bunch = $2.025/stem — unchanged here:
  // the sync only touches SALE prices, never item costs.
});

test("only selected products are imported; single-variant becomes Standard", async () => {
  const res = await syncWebsiteProducts(prisma, {
    ids: ["7001", "7002"],
    fetchImpl: mkFetcher(catalog()),
  });
  assert.equal(res.imported, 2);
  assert.equal(res.updated, 0);
  assert.equal(res.archived, 0);

  const products = await prisma.product.findMany({
    where: { shopifyId: { in: ["7001", "7002"] } },
    include: { variants: { include: { lines: true } } },
  });
  created.productIds.push(...products.map((p) => p.id));

  const blush = products.find((p) => p.shopifyId === "7001");
  assert.equal(blush.nameEn, "Blush Serenity");
  assert.equal(blush.nameZh, `粉霞玫瑰${MARK}`);
  assert.equal(blush.productUrl, "https://1stbouquet.com/products/blush-serenity");
  assert.equal(blush.imageUrl, "https://cdn.example.com/blush-serenity.jpg");
  assert.equal(blush.description, "Fresh roses & peonies, wrapped in matte paper.");
  assert.equal(blush.variants.length, 2);
  const medium = blush.variants.find((v) => v.title === "Medium");
  assert.equal(Number(medium.price), 89);
  assert.equal(medium.shopifyVariantId, "80001");
  const large = blush.variants.find((v) => v.title === "Large");
  assert.equal(Number(large.compareAtPrice), 139);

  const bundle = products.find((p) => p.shopifyId === "7002");
  assert.equal(bundle.variants.length, 1);
  assert.equal(bundle.variants[0].title, "Standard"); // was "Default Title"

  // give the Medium variant a recipe so a sale can consume it
  const item = await prisma.item.create({
    data: { nameZh: `测试玫瑰 ${MARK}`, nameEn: "Test Rose", category: "FLOWER", baseUnit: "STEM", isActive: true },
  });
  created.itemId = item.id;
  await updateVariantRecipe(medium.id, [{ itemId: item.id, quantity: 10 }]);

  // NOT imported: the third catalog product stays untracked
  const tulip = await prisma.product.findUnique({ where: { shopifyId: "7003" } });
  assert.equal(tulip, null);

  // first sync = baseline: everything already on the website counts as
  // "known", so the New-on-website list starts EMPTY
  assert.deepEqual(await listNewOnWebsite(prisma), []);
});

test("re-sync is idempotent (no duplicate variants, recipe kept)", async () => {
  const before = await prisma.productVariant.count({ where: { product: { shopifyId: { in: ["7001", "7002"] } } } });
  const linesBefore = await prisma.productLine.count({ where: { variant: { product: { shopifyId: "7001" } } } });
  const res = await syncWebsiteProducts(prisma, { ids: ["7001", "7002"], fetchImpl: mkFetcher(catalog()) });
  assert.equal(res.updated, 2);
  assert.equal(res.imported, 0); // already tracked — selection is a no-op
  const after = await prisma.productVariant.count({ where: { product: { shopifyId: { in: ["7001", "7002"] } } } });
  assert.equal(after, before); // no duplicates created
  // a sync updates prices but never touches the recipe
  const linesAfter = await prisma.productLine.count({ where: { variant: { product: { shopifyId: "7001" } } } });
  assert.equal(linesAfter, linesBefore);
});

test("price change updates the variant but not past sales", async () => {
  const blush = await prisma.product.findUnique({ where: { shopifyId: "7001" }, include: { variants: true } });
  const medium = blush.variants.find((v) => v.shopifyVariantId === "80001");

  // a sale BEFORE the price change keeps its recorded price
  const { createSale } = await import("../src/lib/sale-service.ts");
  const { sale } = await createSale({
    saleDate: "2030-03-01",
    productId: blush.id,
    productVariantId: medium.id,
    quantity: 1,
  });
  assert.equal(sale.unitPrice, 89);

  // website raises the Medium price to 99
  const raised = catalog().map((p) =>
    p.id === 7001
      ? { ...p, variants: p.variants.map((v) => (v.title === "Medium" ? { ...v, price: "99.00" } : v)) }
      : p
  );
  const res = await syncWebsiteProducts(prisma, { fetchImpl: mkFetcher(raised) });
  assert.equal(res.updated, 2);

  const after = await prisma.productVariant.findUnique({ where: { id: medium.id } });
  assert.equal(Number(after.price), 99);
  const saleRow = await prisma.sale.findUnique({ where: { id: sale.id } });
  assert.equal(Number(saleRow.unitPrice), 89); // snapshot untouched
  await prisma.sale.delete({ where: { id: sale.id } });
});

test("a removed tracked product becomes archived, never deleted", async () => {
  // catalog without 7003's sibling: remove 7002 from the website
  const shrunk = catalog().filter((p) => p.id !== 7002);
  const res = await syncWebsiteProducts(prisma, { fetchImpl: mkFetcher(shrunk), pageLimit: 2 });
  assert.equal(res.archived, 1);

  const bundle = await prisma.product.findUnique({
    where: { shopifyId: "7002" },
    include: { variants: true },
  });
  assert.equal(bundle.isActive, false); // archived, still there
  assert.ok(bundle.variants.every((v) => !v.isActive));

  // back on the website → restored to active on the next sync
  const res2 = await syncWebsiteProducts(prisma, { fetchImpl: mkFetcher(catalog()) });
  assert.equal(res2.updated, 2);
  assert.equal(res2.archived, 0);
  const restored = await prisma.product.findUnique({ where: { shopifyId: "7002" } });
  assert.equal(restored.isActive, true);
});

test("a brand-new website product appears in New on website once, then can be imported or dismissed", async () => {
  const withPeony = [
    ...catalog(),
    {
      id: 7004,
      title: `Peony Dream${MARK}`,
      handle: "peony-dream",
      body_html: "<p>Peonies.</p>",
      images: [{ src: "https://cdn.example.com/peony.jpg" }],
      variants: [{ id: 80005, title: "Default Title", price: "75.00", compare_at_price: null, available: true }],
    },
  ];
  const res = await syncWebsiteProducts(prisma, { fetchImpl: mkFetcher(withPeony) });
  assert.equal(res.newOnWebsite.length, 1);
  assert.equal(res.newOnWebsite[0].shopifyId, "7004");

  // it stays in the persistent list until imported or dismissed
  let list = await listNewOnWebsite(prisma);
  assert.ok(list.some((e) => e.shopifyId === "7004"));

  // dismiss → gone from the list (and not re-added by the next sync)
  const { dismissNewOnWebsite } = await import("../src/lib/shopify.ts");
  await dismissNewOnWebsite(prisma, "7004");
  await syncWebsiteProducts(prisma, { fetchImpl: mkFetcher(withPeony) });
  list = await listNewOnWebsite(prisma);
  assert.ok(!list.some((e) => e.shopifyId === "7004"));

  // one-click import removes it from "new" and creates the product
  const imported = await syncWebsiteProducts(prisma, { ids: ["7004"], fetchImpl: mkFetcher(withPeony) });
  assert.equal(imported.imported, 1);
  list = await listNewOnWebsite(prisma);
  assert.ok(!list.some((e) => e.shopifyId === "7004"));
  const peony = await prisma.product.findUnique({ where: { shopifyId: "7004" }, include: { variants: true } });
  created.productIds.push(peony.id);
  assert.equal(peony.variants[0].title, "Standard");
  assert.equal(Number(peony.variants[0].price), 75);
});
