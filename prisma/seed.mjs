// Florist Cost Tracker — database seed (idempotent).
//
// Run on the host:              npm run db:seed
// Run inside Docker (recommended, full node_modules via the migrate service):
//                               npm run docker:seed
//   which is: docker compose run --rm migrate npm run db:seed
//
// Safety properties:
// - A pre-flight pass validates the entire demo catalog (every order line
//   must resolve a conversion factor, every CNY order a rate, etc.) BEFORE
//   anything is written.
// - All writes happen in one transaction — a failure rolls back everything,
//   so re-running after a fix always works.
// - Catalog rows are matched on natural keys and updated in place; demo
//   orders are only inserted while the orders table is empty.
// - All amounts are computed by the SAME pure math module the app API uses
//   (src/lib/purchase-math.ts, imported via node type stripping).
// The pure logic (resolveFactor / buildLine / validateCatalog) is exported
// so it can be dry-run tested without a database.
import { pathToFileURL } from "url";
import { PrismaClient } from "@prisma/client";
import { computeLine, computeOrderTotals } from "../src/lib/purchase-math.ts";

const BASE_CURRENCY = "USD";

// date-only values stored as UTC noon so monthly grouping is stable
const d = (y, m, day) => new Date(Date.UTC(y, m - 1, day, 12));

const UNIT_VALUES = [
  "STEM", "BUNCH", "BOX", "PACK", "SHEET", "ROLL", "METER", "BLOCK", "PIECE",
];

const SUBCATEGORIES = [
  { key: "paper", nameZh: "包装纸", nameEn: "Wrapping Paper" },
  { key: "ribbon", nameZh: "丝带", nameEn: "Ribbon" },
  { key: "foam", nameZh: "花泥", nameEn: "Floral Foam" },
  { key: "card", nameZh: "贺卡", nameEn: "Greeting Card" },
  { key: "cellophane", nameZh: "玻璃纸", nameEn: "Cellophane" },
  { key: "tools", nameZh: "花艺工具", nameEn: "Floral Tools" },
];

export const SUPPLIERS = [
  // ---- local (USD) ----
  { key: "laMarket", name: "洛杉矶花市", nameEn: "Los Angeles Flower Market", type: "FLOWER_MARKET", platform: null, defaultCurrency: "USD", phone: "213-488-1122", notes: "Downtown LA flower market; premium roses, bunches of 20 stems." },
  { key: "ctcMarket", name: "加州花卉交易中心", nameEn: "California Flower Trade Center", type: "FLOWER_MARKET", platform: null, defaultCurrency: "USD", phone: "626-330-2233", notes: "Imports from Ecuador/Colombia; smaller bunches of 10 stems." },
  { key: "bayWholesale", name: "湾区花卉批发", nameEn: "Bay Area Flower Wholesale", type: "FLOWER_MARKET", platform: null, defaultCurrency: "USD", phone: "510-555-3344", notes: null },
  { key: "sfSupply", name: "旧金山花艺资材公司", nameEn: "SF Floral Supply Co.", type: "SUPPLY_VENDOR", platform: null, defaultCurrency: "USD", phone: "415-555-4455", notes: null },
  // ---- online (CNY, Taobao) ----
  { key: "tbHuayu", name: "淘宝·花语包装旗舰店", nameEn: "Huayu Packaging Flagship Store", type: "ONLINE_STORE", platform: "Taobao", defaultCurrency: "CNY", phone: null, notes: "Wrapping paper and cellophane; ships by sea to LA." },
  { key: "tbSilu", name: "淘宝·丝路花艺资材", nameEn: "Silu Floral Supplies", type: "ONLINE_STORE", platform: "Taobao", defaultCurrency: "CNY", phone: null, notes: "Ribbon, foam, wire, cards; sea freight." },
];

export const ITEMS = [
  // ---- flowers (base unit STEM, usually purchased by BUNCH) ----
  { key: "redRose", nameZh: "红玫瑰", nameEn: "Red Rose", category: "FLOWER", baseUnit: "STEM", defaultUnit: "BUNCH", defaultFactor: 20, aliases: ["玫瑰", "rose", "卡罗拉"] },
  { key: "pinkRose", nameZh: "粉玫瑰", nameEn: "Pink Rose", category: "FLOWER", baseUnit: "STEM", defaultUnit: "BUNCH", defaultFactor: 20, aliases: ["戴安娜", "pink rose"] },
  { key: "whiteRose", nameZh: "白玫瑰", nameEn: "White Rose", category: "FLOWER", baseUnit: "STEM", defaultUnit: "BUNCH", defaultFactor: 20, aliases: ["白玫", "white rose"] },
  { key: "lisianthus", nameZh: "洋桔梗", nameEn: "Lisianthus", category: "FLOWER", baseUnit: "STEM", defaultUnit: "BUNCH", defaultFactor: 10, aliases: ["桔梗", "eustoma", "lisianthus"] },
  { key: "carnation", nameZh: "康乃馨", nameEn: "Carnation", category: "FLOWER", baseUnit: "STEM", defaultUnit: "BUNCH", defaultFactor: 20, aliases: ["香石竹", "carnation"] },
  { key: "gyp", nameZh: "满天星", nameEn: "Baby's Breath", category: "FLOWER", baseUnit: "STEM", defaultUnit: "BUNCH", defaultFactor: 10, aliases: ["gypsophila", "gyp"] },
  { key: "eucalyptus", nameZh: "尤加利叶", nameEn: "Eucalyptus", category: "FLOWER", baseUnit: "STEM", defaultUnit: "BUNCH", defaultFactor: 10, aliases: ["尤加利", "eucalyptus"] },
  { key: "sunflower", nameZh: "向日葵", nameEn: "Sunflower", category: "FLOWER", baseUnit: "STEM", defaultUnit: "BUNCH", defaultFactor: 8, aliases: ["太阳花", "sunflower"] },
  // ---- supplies (own base units) ----
  { key: "duplexPaper", nameZh: "双面包装纸", nameEn: "Duplex Wrapping Paper", category: "SUPPLY", subcategory: "paper", baseUnit: "SHEET", defaultUnit: "PACK", defaultFactor: 100, aliases: ["包装纸", "duplex paper"] },
  { key: "koreanPaper", nameZh: "韩式包装纸", nameEn: "Korean Wrapping Paper", category: "SUPPLY", subcategory: "paper", baseUnit: "SHEET", defaultUnit: "PACK", defaultFactor: 50, aliases: ["韩式纸", "korean paper"] },
  { key: "cellophane", nameZh: "玻璃纸", nameEn: "Cellophane", category: "SUPPLY", subcategory: "cellophane", baseUnit: "SHEET", defaultUnit: "SHEET", defaultFactor: null, aliases: ["透明纸", "cellophane"] },
  { key: "satinRibbon", nameZh: "缎带", nameEn: "Satin Ribbon", category: "SUPPLY", subcategory: "ribbon", baseUnit: "METER", defaultUnit: "ROLL", defaultFactor: 25, aliases: ["丝带", "ribbon"] },
  { key: "floralFoam", nameZh: "花泥", nameEn: "Floral Foam", category: "SUPPLY", subcategory: "foam", baseUnit: "BLOCK", defaultUnit: "BLOCK", defaultFactor: null, aliases: ["foam", "花砖"] },
  { key: "greetingCard", nameZh: "贺卡", nameEn: "Greeting Card", category: "SUPPLY", subcategory: "card", baseUnit: "PIECE", defaultUnit: "PIECE", defaultFactor: null, aliases: ["卡片", "card"] },
  { key: "floralTape", nameZh: "花艺胶带", nameEn: "Floral Tape", category: "SUPPLY", subcategory: "tools", baseUnit: "PIECE", defaultUnit: "PIECE", defaultFactor: null, aliases: ["胶带", "tape"] },
  { key: "floralWire", nameZh: "花艺铁丝", nameEn: "Floral Wire", category: "SUPPLY", subcategory: "tools", baseUnit: "PIECE", defaultUnit: "PACK", defaultFactor: 50, aliases: ["铁丝", "wire"] },
];

// Remembered factors differ by supplier — same item, different bunch size.
export const FACTORS = [
  ["redRose", "laMarket", "BUNCH", 20], ["redRose", "ctcMarket", "BUNCH", 10], ["redRose", "bayWholesale", "BUNCH", 20],
  ["pinkRose", "laMarket", "BUNCH", 20], ["pinkRose", "ctcMarket", "BUNCH", 10],
  ["whiteRose", "laMarket", "BUNCH", 20], ["whiteRose", "ctcMarket", "BUNCH", 10],
  ["lisianthus", "laMarket", "BUNCH", 10], ["lisianthus", "bayWholesale", "BUNCH", 10],
  ["carnation", "ctcMarket", "BUNCH", 20], ["carnation", "bayWholesale", "BUNCH", 20],
  ["gyp", "laMarket", "BUNCH", 10], ["gyp", "ctcMarket", "BUNCH", 10],
  ["eucalyptus", "bayWholesale", "BUNCH", 10],
  ["sunflower", "laMarket", "BUNCH", 8], ["sunflower", "ctcMarket", "BUNCH", 8],
  ["duplexPaper", "tbHuayu", "PACK", 100],
  ["koreanPaper", "tbHuayu", "PACK", 50],
  ["satinRibbon", "tbSilu", "ROLL", 25],
  ["floralWire", "tbSilu", "PACK", 50],
];

// Demo purchase orders — three months (Oct/Nov/Dec 2026), December prices
// trending up for a visible pattern in later report charts.
// Local suppliers bill in USD; the two Taobao stores bill in CNY at the
// order-date exchange rate (1 CNY = rate USD).
// line fields: item, qty, unit, and EITHER price (per unit) OR total.
// raw/rawUnit mimic receipt wording (kept for audit).
export const ORDERS = [
  { supplier: "laMarket", date: d(2026, 10, 5), currency: "USD", deliveryFee: 10, lines: [
    { item: "redRose", qty: 30, unit: "BUNCH", price: 32, raw: "Red Rose bundle", rawUnit: "bunch" },
    { item: "pinkRose", qty: 10, unit: "BUNCH", price: 34 },
    { item: "lisianthus", qty: 8, unit: "BUNCH", price: 24 },
    { item: "eucalyptus", qty: 5, unit: "BUNCH", price: 15 },
  ] },
  { supplier: "ctcMarket", date: d(2026, 10, 12), currency: "USD", lines: [
    { item: "redRose", qty: 20, unit: "BUNCH", price: 18, raw: "Rosas rojas", rawUnit: "bundle" },
    { item: "carnation", qty: 15, unit: "BUNCH", price: 18 },
    { item: "gyp", qty: 10, unit: "BUNCH", price: 12 },
    { item: "sunflower", qty: 5, unit: "BUNCH", price: 30 },
  ] },
  { supplier: "bayWholesale", date: d(2026, 10, 19), currency: "USD", deliveryFee: 15, lines: [
    { item: "lisianthus", qty: 12, unit: "BUNCH", price: 23 },
    { item: "carnation", qty: 10, unit: "BUNCH", price: 17 },
    { item: "eucalyptus", qty: 8, unit: "BUNCH", price: 14 },
  ] },
  { supplier: "sfSupply", date: d(2026, 10, 26), currency: "USD", lines: [
    { item: "duplexPaper", qty: 6, unit: "PACK", price: 18 },
    { item: "koreanPaper", qty: 4, unit: "PACK", total: 88 },
    { item: "cellophane", qty: 200, unit: "SHEET", price: 0.35 },
    { item: "floralTape", qty: 20, unit: "PIECE", price: 1.2 },
  ] },
  { supplier: "tbHuayu", date: d(2026, 10, 28), currency: "CNY", rate: 0.1405, deliveryFee: 12, lines: [
    { item: "duplexPaper", qty: 6, unit: "PACK", price: 32 },
    { item: "koreanPaper", qty: 4, unit: "PACK", total: 100 },
    { item: "cellophane", qty: 200, unit: "SHEET", price: 0.32 },
  ] },
  { supplier: "tbSilu", date: d(2026, 10, 28), currency: "CNY", rate: 0.1405, lines: [
    { item: "satinRibbon", qty: 10, unit: "ROLL", price: 15 },
    { item: "floralFoam", qty: 40, unit: "BLOCK", price: 4.2 },
    { item: "greetingCard", qty: 100, unit: "PIECE", price: 0.5 },
    { item: "floralWire", qty: 2, unit: "PACK", price: 7.5 },
  ] },
  { supplier: "laMarket", date: d(2026, 11, 4), currency: "USD", deliveryFee: 10, lines: [
    { item: "redRose", qty: 35, unit: "BUNCH", price: 28 },
    { item: "whiteRose", qty: 10, unit: "BUNCH", price: 30 },
    { item: "lisianthus", qty: 10, unit: "BUNCH", price: 22 },
  ] },
  { supplier: "ctcMarket", date: d(2026, 11, 11), currency: "USD", lines: [
    { item: "redRose", qty: 25, unit: "BUNCH", price: 16 },
    { item: "pinkRose", qty: 15, unit: "BUNCH", price: 17 },
    { item: "carnation", qty: 20, unit: "BUNCH", price: 16.5 },
    { item: "sunflower", qty: 8, unit: "BUNCH", price: 28 },
  ] },
  { supplier: "bayWholesale", date: d(2026, 11, 18), currency: "USD", otherFee: 5, feesNote: "pallet fee", lines: [
    { item: "lisianthus", qty: 15, unit: "BUNCH", price: 21 },
    { item: "carnation", qty: 12, unit: "BUNCH", price: 16 },
    { item: "eucalyptus", qty: 10, unit: "BUNCH", price: 13 },
  ] },
  { supplier: "sfSupply", date: d(2026, 11, 20), currency: "USD", lines: [
    { item: "duplexPaper", qty: 8, unit: "PACK", price: 17.5 },
    { item: "koreanPaper", qty: 5, unit: "PACK", total: 110 },
    { item: "cellophane", qty: 300, unit: "SHEET", price: 0.32 },
  ] },
  { supplier: "tbSilu", date: d(2026, 11, 24), currency: "CNY", rate: 0.1398, lines: [
    { item: "satinRibbon", qty: 15, unit: "ROLL", price: 14.5 },
    { item: "floralFoam", qty: 60, unit: "BLOCK", price: 4.0 },
    { item: "greetingCard", qty: 150, unit: "PIECE", price: 0.48 },
    { item: "floralWire", qty: 3, unit: "PACK", price: 7.2 },
  ] },
  { supplier: "laMarket", date: d(2026, 12, 2), currency: "USD", deliveryFee: 15, lines: [
    { item: "redRose", qty: 50, unit: "BUNCH", price: 40, raw: "Red Rose bundle", rawUnit: "bunch" },
    { item: "pinkRose", qty: 20, unit: "BUNCH", price: 42 },
    { item: "lisianthus", qty: 15, unit: "BUNCH", price: 26 },
  ] },
  { supplier: "ctcMarket", date: d(2026, 12, 5), currency: "USD", lines: [
    { item: "redRose", qty: 40, unit: "BUNCH", price: 20 },
    { item: "carnation", qty: 25, unit: "BUNCH", price: 18 },
    { item: "gyp", qty: 20, unit: "BUNCH", price: 13 },
    { item: "sunflower", qty: 10, unit: "BUNCH", price: 32 },
  ] },
  { supplier: "bayWholesale", date: d(2026, 12, 7), currency: "USD", deliveryFee: 15, otherFee: 5, feesNote: "pallet fee", lines: [
    { item: "lisianthus", qty: 20, unit: "BUNCH", price: 24 },
    { item: "eucalyptus", qty: 12, unit: "BUNCH", price: 15 },
    { item: "carnation", qty: 15, unit: "BUNCH", price: 17.5 },
  ] },
  { supplier: "tbHuayu", date: d(2026, 12, 8), currency: "CNY", rate: 0.1408, deliveryFee: 12, lines: [
    { item: "duplexPaper", qty: 10, unit: "PACK", price: 33 },
    { item: "koreanPaper", qty: 6, unit: "PACK", total: 150 },
    { item: "cellophane", qty: 400, unit: "SHEET", price: 0.3 },
  ] },
  { supplier: "tbSilu", date: d(2026, 12, 9), currency: "CNY", rate: 0.1408, lines: [
    { item: "satinRibbon", qty: 20, unit: "ROLL", price: 15.5 },
    { item: "floralFoam", qty: 80, unit: "BLOCK", price: 4.5 },
    { item: "greetingCard", qty: 200, unit: "PIECE", price: 0.5 },
    { item: "floralWire", qty: 4, unit: "PACK", price: 7.5 },
  ] },
];

const ITEM_BY_KEY = new Map(ITEMS.map((i) => [i.key, i]));
const SUPPLIER_BY_KEY = new Map(SUPPLIERS.map((s) => [s.key, s]));

// ---------- pure logic (exported for dry-run testing) ----------

// Factor resolution mirrors the app: explicit line factor → remembered
// (item, supplier, unit) factor → item default. Base-unit lines need none.
export function resolveFactor(line, supplierKey) {
  const cat = ITEM_BY_KEY.get(line.item);
  if (!cat) return null;
  if (line.unit === cat.baseUnit) return 1;
  if (line.factor != null && line.factor > 0) return line.factor;
  const remembered = FACTORS.find(
    ([ik, sk, unit]) => ik === line.item && sk === supplierKey && unit === line.unit
  );
  if (remembered) return remembered[3];
  return cat.defaultFactor ?? null;
}

// Computes one line via the SAME pure math the app API uses. Returns both
// the Prisma-ready strings and the Decimal lineTotal for order totals.
export function buildLine(line, supplierKey, itemId, rate) {
  const cat = ITEM_BY_KEY.get(line.item);
  if (!cat) throw new Error(`Unknown seed item: ${line.item}`);
  const result = computeLine(
    {
      quantity: line.qty,
      purchaseUnit: line.unit,
      // resolve from the seed's own factor memory / item default — the same
      // prefill logic the purchase form uses before the user confirms
      conversionFactor: line.factor ?? resolveFactor(line, supplierKey),
      unitPrice: line.price ?? null,
      lineTotal: line.total ?? null,
    },
    { baseUnit: cat.baseUnit, exchangeRateToBase: rate }
  );
  if (!result.ok) {
    throw new Error(`Seed line invalid (${result.code}): ${line.item} ${line.unit}`);
  }
  const c = result.line;
  return {
    lineTotal: c.lineTotal,
    data: {
      itemId,
      rawItemName: line.raw ?? null,
      rawUnit: line.rawUnit ?? null,
      quantity: c.quantity.toFixed(3),
      purchaseUnit: c.purchaseUnit,
      conversionFactor: c.conversionFactor.toFixed(4),
      baseQuantity: c.baseQuantity.toFixed(3),
      unitPrice: c.unitPrice.toFixed(4),
      lineTotal: c.lineTotal.toFixed(2),
      costPerBaseUnit: c.costPerBaseUnit.toFixed(4),
      lineTotalBase: c.lineTotalBase.toFixed(2),
      costPerBaseUnitBase: c.costPerBaseUnitBase.toFixed(4),
    },
  };
}

// Validation of the whole catalog — collects every problem at once.
export function validateCatalog(orders = ORDERS) {
  const problems = [];
  orders.forEach((o, oi) => {
    const where = `order #${oi + 1} (${o.date.toISOString().slice(0, 10)}, ${o.supplier})`;
    if (!SUPPLIER_BY_KEY.has(o.supplier)) {
      problems.push(`${where}: unknown supplier "${o.supplier}"`);
    }
    if (!["USD", "CNY"].includes(o.currency)) {
      problems.push(`${where}: unknown currency "${o.currency}"`);
    }
    if (o.currency !== BASE_CURRENCY && !(o.rate > 0)) {
      problems.push(`${where}: non-base-currency order needs a positive exchange rate`);
    }
    o.lines.forEach((l, li) => {
      const at = `${where} line #${li + 1}`;
      if (!ITEM_BY_KEY.has(l.item)) {
        problems.push(`${at}: unknown item "${l.item}"`);
        return;
      }
      const cat = ITEM_BY_KEY.get(l.item);
      if (!UNIT_VALUES.includes(l.unit)) {
        problems.push(`${at}: invalid unit "${l.unit}"`);
      } else if (
        cat.category === "FLOWER" &&
        !["STEM", "BUNCH", "BOX", "PACK"].includes(l.unit)
      ) {
        problems.push(
          `${at}: ${l.item} is a FLOWER — "${l.unit}" is not a valid flower purchase unit`
        );
      }
      const factor = resolveFactor(l, o.supplier);
      if (factor == null || factor <= 0) {
        problems.push(
          `${at}: ${l.item} ${l.qty} ${l.unit} has no conversion factor (no explicit factor, no remembered factor, no item default)`
        );
      }
      if ((l.price == null) === (l.total == null)) {
        problems.push(`${at}: ${l.item} must have exactly one of price / total`);
      }
    });
  });
  return problems;
}

export async function main(prisma = new PrismaClient()) {
  // 1. pre-flight — nothing is written unless the whole catalog is valid
  const problems = validateCatalog();
  if (problems.length > 0) {
    console.error(
      `Seed data is invalid — ${problems.length} problem(s), nothing was written:`
    );
    for (const p of problems) console.error("  - " + p);
    process.exitCode = 1;
    return;
  }

  // 2. one transaction — a failure rolls back everything
  const result = await prisma.$transaction(async (tx) => {
    const counts = { newAliases: 0, createdOrders: 0, ordersSkipped: false, createdSales: 0, salesSkipped: false, createdWastages: 0, createdStocktake: 0 };

    // weighted average cost of an item up to (excluding) a date — used to
    // snapshot COGS for demo sales and the stocktake
    async function wacAt(tx2, itemId, date) {
      const rows = await tx2.$queryRaw`
        SELECT COALESCE(SUM(l."lineTotalBase"), 0) AS spend, COALESCE(SUM(l."baseQuantity"), 0) AS qty
        FROM "purchase_lines" l
        JOIN "purchase_orders" o ON o."id" = l."orderId"
        WHERE l."itemId" = ${itemId} AND o."orderDate" < ${date}`;
      return { spend: Number(rows[0]?.spend ?? 0), qty: Number(rows[0]?.qty ?? 0) };
    }

    // subcategories (natural key: category + nameZh)
    const subcats = {};
    for (const s of SUBCATEGORIES) {
      let row = await tx.subcategory.findFirst({
        where: { category: "SUPPLY", nameZh: s.nameZh },
      });
      if (!row) {
        row = await tx.subcategory.create({
          data: { nameZh: s.nameZh, nameEn: s.nameEn, category: "SUPPLY" },
        });
      } else {
        row = await tx.subcategory.update({
          where: { id: row.id },
          data: { nameEn: s.nameEn },
        });
      }
      subcats[s.key] = row;
    }

    // suppliers (natural key: name)
    const suppliers = {};
    for (const s of SUPPLIERS) {
      let row = await tx.supplier.findFirst({ where: { name: s.name } });
      const data = {
        name: s.name,
        nameEn: s.nameEn,
        type: s.type,
        platform: s.platform,
        defaultCurrency: s.defaultCurrency,
        phone: s.phone,
        notes: s.notes,
      };
      if (!row) {
        row = await tx.supplier.create({ data });
      } else {
        row = await tx.supplier.update({ where: { id: row.id }, data });
      }
      suppliers[s.key] = row;
    }

    // items (natural key: nameZh + category)
    const items = {};
    for (const it of ITEMS) {
      let row = await tx.item.findFirst({
        where: { nameZh: it.nameZh, category: it.category },
      });
      const data = {
        nameZh: it.nameZh,
        nameEn: it.nameEn,
        category: it.category,
        baseUnit: it.baseUnit,
        subcategoryId: it.subcategory ? subcats[it.subcategory].id : null,
        defaultPurchaseUnit: it.defaultUnit,
        defaultConversionFactor: it.defaultFactor,
      };
      if (!row) {
        row = await tx.item.create({ data });
      } else {
        row = await tx.item.update({ where: { id: row.id }, data });
      }
      items[it.key] = row;
    }

    // aliases (never steal an alias that already exists anywhere)
    for (const it of ITEMS) {
      for (const a of it.aliases) {
        const aliasLower = a.trim().toLowerCase();
        const exists = await tx.itemAlias.findUnique({ where: { aliasLower } });
        if (exists) continue;
        await tx.itemAlias.create({
          data: { itemId: items[it.key].id, alias: a.trim(), aliasLower },
        });
        counts.newAliases++;
      }
    }

    // remembered conversion factors (upsert on the unique triple)
    for (const [ik, sk, unit, factor] of FACTORS) {
      await tx.conversionFactor.upsert({
        where: {
          itemId_supplierId_purchaseUnit: {
            itemId: items[ik].id,
            supplierId: suppliers[sk].id,
            purchaseUnit: unit,
          },
        },
        update: { factor },
        create: {
          itemId: items[ik].id,
          supplierId: suppliers[sk].id,
          purchaseUnit: unit,
          factor,
        },
      });
    }

    // purchase orders — only while the table is empty (idempotent)
    const orderCount = await tx.purchaseOrder.count();
    if (orderCount === 0) {
      for (const o of ORDERS) {
        const rate = o.currency === BASE_CURRENCY ? 1 : o.rate;
        const built = o.lines.map((l) =>
          buildLine(l, o.supplier, items[l.item].id, rate)
        );
        const totals = computeOrderTotals({
          lines: built.map((b) => ({ lineTotal: b.lineTotal })),
          deliveryFee: o.deliveryFee ?? 0,
          otherFee: o.otherFee ?? 0,
          exchangeRateToBase: rate,
        });
        await tx.purchaseOrder.create({
          data: {
            supplierId: suppliers[o.supplier].id,
            orderDate: o.date,
            source: "MANUAL",
            currency: o.currency,
            exchangeRateToBase: rate.toFixed(6),
            // demo data keeps its fixed rates, marked as seed provenance
            rateSource: o.currency === BASE_CURRENCY ? null : "seed",
            rateDate: o.currency === BASE_CURRENCY ? null : new Date(Date.UTC(o.date.getUTCFullYear(), o.date.getUTCMonth(), 1, 12)),
            deliveryFee: totals.deliveryFee.toFixed(2),
            otherFee: totals.otherFee.toFixed(2),
            feesNote: o.feesNote ?? null,
            subtotal: totals.subtotal.toFixed(2),
            subtotalBase: totals.subtotalBase.toFixed(2),
            deliveryFeeBase: totals.deliveryFeeBase.toFixed(2),
            otherFeeBase: totals.otherFeeBase.toFixed(2),
            totalBase: totals.totalBase.toFixed(2),
            lines: { create: built.map((b) => b.data) },
          },
        });
        counts.createdOrders++;
      }
    } else {
      counts.ordersSkipped = true;
    }

    // demo exchange rates into the same cache the app uses (source "seed"),
    // so reports/forms have rates even before the first real fetch
    for (const r of [
      { currency: "CNY", month: "2026-10", rate: "0.140500" },
      { currency: "CNY", month: "2026-11", rate: "0.139800" },
      { currency: "CNY", month: "2026-12", rate: "0.140800" },
    ]) {
      await tx.exchangeRate.upsert({
        where: { currency_month: { currency: r.currency, month: r.month } },
        // never clobber a rate the app already fetched (source "auto")
        update: {},
        create: {
          currency: r.currency,
          month: r.month,
          rate: r.rate,
          rateDate: new Date(`${r.month}-01T12:00:00Z`),
          source: "seed",
        },
      });
    }
    counts.exchangeRates = 3;

    // ---------- Phase 5: products / sales / wastage / stocktake ----------
    // Products are matched on nameZh (natural key) and refreshed in place;
    // sales, wastages and the stocktake are only inserted while their
    // tables are empty (same idempotency rule as the purchase orders).

    const products = {};
    for (const p of PRODUCTS) {
      let row = await tx.product.findFirst({ where: { nameZh: p.nameZh } });
      const data = {
        nameZh: p.nameZh,
        nameEn: p.nameEn,
        defaultPrice: p.price.toFixed(2),
        isActive: true,
      };
      if (row) {
        row = await tx.product.update({ where: { id: row.id }, data });
      } else {
        row = await tx.product.create({ data });
      }
      // the recipe lives on a single "Standard" variant (demo products are
      // not synced from the website)
      let variant = await tx.productVariant.findFirst({
        where: { productId: row.id, title: "Standard" },
      });
      if (!variant) {
        variant = await tx.productVariant.create({
          data: { productId: row.id, title: "Standard", price: p.price.toFixed(2) },
        });
      }
      await tx.productVariant.update({
        where: { id: variant.id },
        data: { price: p.price.toFixed(2), isActive: true },
      });
      await tx.productLine.deleteMany({ where: { variantId: variant.id } });
      await tx.productLine.createMany({
        data: p.lines.map(([ik, qty]) => ({
          variantId: variant.id,
          itemId: items[ik].id,
          quantity: qty.toFixed(3),
        })),
      });
      products[p.key] = { product: row, variant };
    }

    const saleCount = await tx.sale.count();
    if (saleCount === 0) {
      for (const s of SALES) {
        const { product, variant } = products[s.product];
        const unitPrice = s.price ?? Number(variant.price);
        const recipe = await tx.productLine.findMany({ where: { variantId: variant.id } });
        // snapshot COGS from the weighted average cost at sale time
        let cogs = 0;
        const lineData = [];
        for (const l of recipe) {
          const w = await wacAt(tx, l.itemId, s.date);
          const costPerUnit = w.qty > 0 ? w.spend / w.qty : 0;
          const qty = Number(l.quantity) * s.qty;
          cogs += qty * costPerUnit;
          lineData.push({
            itemId: l.itemId,
            quantity: qty.toFixed(3),
            costPerUnit: costPerUnit.toFixed(4),
            costBase: (qty * costPerUnit).toFixed(2),
          });
        }
        await tx.sale.create({
          data: {
            saleDate: s.date,
            productId: product.id,
            productVariantId: variant.id,
            quantity: s.qty.toFixed(3),
            unitPrice: unitPrice.toFixed(2),
            revenue: (s.qty * unitPrice).toFixed(2),
            cogs: cogs.toFixed(2),
            note: null,
            lines: { create: lineData },
          },
        });
        counts.createdSales++;
      }
    } else {
      counts.salesSkipped = true;
    }

    const wasteCount = await tx.wastage.count();
    if (wasteCount === 0) {
      for (const w of WASTAGES) {
        const wac = await wacAt(tx, items[w.item].id, w.date);
        const costPerUnit = wac.qty > 0 ? wac.spend / wac.qty : 0;
        await tx.wastage.create({
          data: {
            wasteDate: w.date,
            itemId: items[w.item].id,
            quantity: w.qty.toFixed(3),
            reason: w.reason,
            costBase: (w.qty * costPerUnit).toFixed(2),
          },
        });
        counts.createdWastages++;
      }
    }

    const takeCount = await tx.stocktake.count();
    if (takeCount === 0) {
      const allItems = await tx.item.findMany();
      const book = new Map();
      for (const it of allItems) {
        const [pur, sold, wasted] = await Promise.all([
          tx.purchaseLine.aggregate({
            _sum: { baseQuantity: true },
            where: { itemId: it.id, order: { orderDate: { lt: STOCKTAKE.date } } },
          }),
          tx.saleLine.aggregate({
            _sum: { quantity: true },
            where: { itemId: it.id, sale: { saleDate: { lt: STOCKTAKE.date } } },
          }),
          tx.wastage.aggregate({
            _sum: { quantity: true },
            where: { itemId: it.id, wasteDate: { lt: STOCKTAKE.date } },
          }),
        ]);
        const b =
          Number(pur._sum.baseQuantity ?? 0) -
          Number(sold._sum.quantity ?? 0) -
          Number(wasted._sum.quantity ?? 0);
        book.set(it.id, b);
      }
      const takeItems = allItems.filter(
        (it) => ITEMS.some((x) => x.nameZh === it.nameZh && x.category === it.category)
      );
      const take = await tx.stocktake.create({
        data: {
          takeDate: STOCKTAKE.date,
          status: "CONFIRMED",
          note: STOCKTAKE.noteEn,
          confirmedAt: new Date(STOCKTAKE.date.getTime() + 11 * 3600 * 1000),
        },
      });
      for (const it of takeItems) {
        const b = book.get(it.id) ?? 0;
        const diffKey = Object.entries(items).find(([, row]) => row.id === it.id)?.[0];
        const diff = STOCKTAKE.diffs[diffKey] ?? 0;
        const counted = b + diff;
        const wac = await wacAt(tx, it.id, STOCKTAKE.date);
        const costPerUnit = wac.qty > 0 ? wac.spend / wac.qty : 0;
        await tx.stocktakeLine.create({
          data: {
            stocktakeId: take.id,
            itemId: it.id,
            bookQty: b.toFixed(3),
            countedQty: counted.toFixed(3),
            diffQty: diff.toFixed(3),
            costPerUnit: costPerUnit.toFixed(4),
            costBase: (diff < 0 ? -diff * costPerUnit : 0).toFixed(2),
          },
        });
      }
      counts.createdStocktake = takeItems.length;
    }

    return counts;
  });

  console.log("Seed complete:");
  console.log(`  subcategories: ${SUBCATEGORIES.length}`);
  console.log(`  suppliers: ${SUPPLIERS.length} (3 local USD wholesalers, 1 local USD vendor, 2 Taobao CNY stores)`);
  console.log(`  items: ${ITEMS.length} (added ${result.newAliases} new aliases)`);
  console.log(`  conversion factors: ${FACTORS.length}`);
  if (result.ordersSkipped) {
    console.log(
      "  purchase orders: skipped (orders already exist — demo data not duplicated)"
    );
  } else {
    console.log(
      `  purchase orders: created ${result.createdOrders} demo orders (~3 months, USD + CNY)`
    );
  }
  if (result.salesSkipped) {
    console.log("  sales/wastage/stocktake: skipped (sales already exist)");
  } else {
    console.log(
      `  sales: created ${result.createdSales} demo sales (Nov–Dec 2026), ${result.createdWastages} wastage entries, 1 confirmed stocktake (${result.createdStocktake} lines)`
    );
  }
}

// ---------- Phase 5 demo data: products, sales, wastage, stocktake ----------

// Recipes reference items by key; quantities are in the item's BASE units
// (whole stems/sheets/cards, decimal meters of ribbon).
export const PRODUCTS = [
  { key: "classicRose", nameZh: "经典红玫瑰花束", nameEn: "Classic Red Rose Bouquet", price: 89, lines: [
    ["redRose", 11], ["eucalyptus", 3], ["duplexPaper", 2], ["satinRibbon", 1.5], ["greetingCard", 1],
  ] },
  { key: "sunshine", nameZh: "向日葵阳光花束", nameEn: "Sunflower Sunshine Bouquet", price: 65, lines: [
    ["sunflower", 6], ["gyp", 4], ["koreanPaper", 3], ["satinRibbon", 1.5],
  ] },
  { key: "blush", nameZh: "粉黛情人花束", nameEn: "Blush Lisianthus Bouquet", price: 75, lines: [
    ["pinkRose", 9], ["lisianthus", 3], ["eucalyptus", 2], ["duplexPaper", 2], ["floralTape", 1],
  ] },
  { key: "elegance", nameZh: "白玫瑰优雅花束", nameEn: "White Elegance Bouquet", price: 95, lines: [
    ["whiteRose", 12], ["gyp", 5], ["cellophane", 2], ["koreanPaper", 2], ["satinRibbon", 2], ["greetingCard", 1],
  ] },
];

// Deterministic demo sales (no randomness — re-runs produce the same data).
// price: omitted → product default; a couple of overrides show discounts.
export const SALES = [
  { product: "classicRose", date: d(2026, 11, 11), qty: 1 },
  { product: "sunshine", date: d(2026, 11, 12), qty: 2 },
  { product: "blush", date: d(2026, 11, 14), qty: 1 },
  { product: "classicRose", date: d(2026, 11, 15), qty: 2 },
  { product: "elegance", date: d(2026, 11, 16), qty: 1 },
  { product: "sunshine", date: d(2026, 11, 18), qty: 1 },
  { product: "classicRose", date: d(2026, 11, 19), qty: 1, price: 85 },
  { product: "blush", date: d(2026, 11, 21), qty: 2 },
  { product: "elegance", date: d(2026, 11, 22), qty: 1 },
  { product: "sunshine", date: d(2026, 11, 23), qty: 2 },
  { product: "classicRose", date: d(2026, 11, 25), qty: 3 },
  { product: "blush", date: d(2026, 11, 26), qty: 1 },
  { product: "elegance", date: d(2026, 11, 27), qty: 2 },
  { product: "sunshine", date: d(2026, 11, 28), qty: 1 },
  { product: "classicRose", date: d(2026, 11, 29), qty: 2 },
  { product: "blush", date: d(2026, 12, 1), qty: 1 },
  { product: "elegance", date: d(2026, 12, 2), qty: 1 },
  { product: "sunshine", date: d(2026, 12, 3), qty: 2 },
  { product: "classicRose", date: d(2026, 12, 4), qty: 2, price: 85 },
  { product: "blush", date: d(2026, 12, 5), qty: 2 },
  { product: "classicRose", date: d(2026, 12, 6), qty: 1 },
  { product: "elegance", date: d(2026, 12, 7), qty: 2 },
  { product: "sunshine", date: d(2026, 12, 8), qty: 1 },
  { product: "classicRose", date: d(2026, 12, 9), qty: 2 },
];

export const WASTAGES = [
  { item: "redRose", date: d(2026, 11, 20), qty: 5, reason: "样花枯萎" },
  { item: "sunflower", date: d(2026, 11, 24), qty: 2, reason: "Wilted heads" },
  { item: "duplexPaper", date: d(2026, 11, 27), qty: 3, reason: "Torn in storage" },
  { item: "satinRibbon", date: d(2026, 12, 2), qty: 0.5, reason: "Offcuts" },
];

// One past CONFIRMED stocktake (Nov 30): counted = book + diff. The book
// quantity is computed from the database at seed time, so the adjustment
// stays consistent with whatever purchases/sales already exist.
export const STOCKTAKE = {
  date: d(2026, 11, 30),
  noteZh: "月底例行盘点",
  noteEn: "Month-end routine count",
  // intended differences (item key → diff in base units)
  diffs: { redRose: -12, duplexPaper: 3 },
};

// run directly (prisma db seed / node prisma/seed.mjs), not when imported by tests
const isEntry =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntry) {
  const prisma = new PrismaClient();
  main(prisma)
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
