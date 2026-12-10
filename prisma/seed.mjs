// Florist Cost Tracker — database seed (idempotent).
//
// Run on the host:              npm run db:seed
// Run inside Docker (recommended, full node_modules via the migrate service):
//                               npm run docker:seed
//   which is: docker compose run --rm migrate npm run db:seed
//
// Safe to run repeatedly: suppliers / subcategories / items / aliases /
// conversion factors are matched on natural keys and updated in place;
// demo purchase orders are only inserted while the orders table is empty.
import pkg from "@prisma/client";

const { PrismaClient } = pkg;
const prisma = new PrismaClient();

// ---------- rounding helpers (keep computed columns consistent) ----------
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const r4 = (n) => Math.round(n * 10000) / 10000;

// date-only values stored as UTC noon so monthly grouping is stable
const d = (y, m, day) => new Date(Date.UTC(y, m - 1, day, 12));

// ---------- demo catalog ----------

const SUBCATEGORIES = [
  { key: "paper", nameZh: "包装纸", nameEn: "Wrapping Paper" },
  { key: "ribbon", nameZh: "丝带", nameEn: "Ribbon" },
  { key: "foam", nameZh: "花泥", nameEn: "Floral Foam" },
  { key: "card", nameZh: "贺卡", nameEn: "Greeting Card" },
  { key: "cellophane", nameZh: "玻璃纸", nameEn: "Cellophane" },
  { key: "tools", nameZh: "花艺工具", nameEn: "Floral Tools" },
];

const SUPPLIERS = [
  { key: "lingnan", name: "岭南花卉市场", nameEn: "Lingnan Flower Market", type: "FLOWER_MARKET", phone: "020-8888-1111", notes: "Roses cheapest here; bunches of 20 stems." },
  { key: "baiyun", name: "白云花卉批发市场", nameEn: "Baiyun Flower Wholesale Market", type: "FLOWER_MARKET", phone: "020-8888-2222", notes: "Sources from Kunming farms; bunches of 10 stems." },
  { key: "fangcun", name: "芳村花卉世界", nameEn: "Fangcun Flower World", type: "FLOWER_MARKET", phone: "020-8888-3333", notes: null },
  { key: "huacai", name: "华彩包装材料店", nameEn: "Huacai Packaging Supplies", type: "SUPPLY_VENDOR", phone: "020-6666-1111", notes: null },
  { key: "lvyi", name: "绿艺花艺资材行", nameEn: "Lvyi Florist Supplies", type: "SUPPLY_VENDOR", phone: "020-6666-2222", notes: null },
];

const ITEMS = [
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

// Remembered factors differ by market — same item, different bunch size.
const FACTORS = [
  ["redRose", "lingnan", "BUNCH", 20], ["redRose", "baiyun", "BUNCH", 10], ["redRose", "fangcun", "BUNCH", 20],
  ["pinkRose", "lingnan", "BUNCH", 20], ["pinkRose", "baiyun", "BUNCH", 10],
  ["whiteRose", "lingnan", "BUNCH", 20], ["whiteRose", "baiyun", "BUNCH", 10],
  ["lisianthus", "lingnan", "BUNCH", 10], ["lisianthus", "fangcun", "BUNCH", 10],
  ["carnation", "baiyun", "BUNCH", 20], ["carnation", "fangcun", "BUNCH", 20],
  ["gyp", "lingnan", "BUNCH", 10], ["gyp", "baiyun", "BUNCH", 10],
  ["eucalyptus", "fangcun", "BUNCH", 10],
  ["sunflower", "lingnan", "BUNCH", 8], ["sunflower", "baiyun", "BUNCH", 8],
  ["duplexPaper", "huacai", "PACK", 100],
  ["koreanPaper", "huacai", "PACK", 50],
  ["satinRibbon", "lvyi", "ROLL", 25],
  ["floralWire", "lvyi", "PACK", 50],
];

// Demo purchase orders — three months (Oct/Nov/Dec 2026), December prices
// trending up for a visible pattern in later report charts.
// line fields: item, qty, unit, and EITHER price (per unit) OR total.
// raw/rawUnit mimic receipt wording (kept for audit).
const ORDERS = [
  { supplier: "lingnan", date: d(2026, 10, 5), deliveryFee: 15, lines: [
    { item: "redRose", qty: 30, unit: "BUNCH", price: 52, raw: "卡罗拉玫瑰", rawUnit: "扎" },
    { item: "pinkRose", qty: 10, unit: "BUNCH", price: 55 },
    { item: "lisianthus", qty: 8, unit: "BUNCH", price: 40 },
    { item: "eucalyptus", qty: 5, unit: "BUNCH", price: 20 },
  ] },
  { supplier: "baiyun", date: d(2026, 10, 12), lines: [
    { item: "redRose", qty: 20, unit: "BUNCH", price: 28, raw: "玫瑰", rawUnit: "扎" },
    { item: "carnation", qty: 15, unit: "BUNCH", price: 32 },
    { item: "gyp", qty: 10, unit: "BUNCH", price: 19 },
    { item: "sunflower", qty: 5, unit: "BUNCH", price: 42 },
  ] },
  { supplier: "fangcun", date: d(2026, 10, 19), deliveryFee: 20, lines: [
    { item: "lisianthus", qty: 12, unit: "BUNCH", price: 39 },
    { item: "carnation", qty: 10, unit: "BUNCH", price: 31 },
    { item: "eucalyptus", qty: 8, unit: "BUNCH", price: 21 },
  ] },
  { supplier: "huacai", date: d(2026, 10, 26), lines: [
    { item: "duplexPaper", qty: 6, unit: "PACK", price: 35 },
    { item: "koreanPaper", qty: 4, unit: "PACK", total: 168 },
    { item: "cellophane", qty: 200, unit: "SHEET", price: 0.6 },
  ] },
  { supplier: "lvyi", date: d(2026, 10, 26), lines: [
    { item: "satinRibbon", qty: 10, unit: "ROLL", price: 28 },
    { item: "floralFoam", qty: 40, unit: "BLOCK", price: 6.5 },
    { item: "greetingCard", qty: 100, unit: "PIECE", price: 0.8 },
    { item: "floralWire", qty: 2, unit: "PACK", price: 12 },
  ] },
  { supplier: "lingnan", date: d(2026, 11, 4), deliveryFee: 15, lines: [
    { item: "redRose", qty: 35, unit: "BUNCH", price: 46 },
    { item: "whiteRose", qty: 10, unit: "BUNCH", price: 45 },
    { item: "lisianthus", qty: 10, unit: "BUNCH", price: 38 },
  ] },
  { supplier: "baiyun", date: d(2026, 11, 11), lines: [
    { item: "redRose", qty: 25, unit: "BUNCH", price: 25 },
    { item: "pinkRose", qty: 15, unit: "BUNCH", price: 26 },
    { item: "carnation", qty: 20, unit: "BUNCH", price: 29 },
    { item: "sunflower", qty: 8, unit: "BUNCH", price: 39 },
  ] },
  { supplier: "fangcun", date: d(2026, 11, 18), otherFee: 10, feesNote: "装卸费", lines: [
    { item: "lisianthus", qty: 15, unit: "BUNCH", price: 36 },
    { item: "carnation", qty: 12, unit: "BUNCH", price: 30 },
    { item: "eucalyptus", qty: 10, unit: "BUNCH", price: 20 },
  ] },
  { supplier: "huacai", date: d(2026, 11, 20), lines: [
    { item: "duplexPaper", qty: 8, unit: "PACK", price: 34 },
    { item: "koreanPaper", qty: 5, unit: "PACK", total: 205 },
    { item: "cellophane", qty: 300, unit: "SHEET", price: 0.55 },
  ] },
  { supplier: "lvyi", date: d(2026, 11, 24), lines: [
    { item: "satinRibbon", qty: 15, unit: "ROLL", price: 26 },
    { item: "floralFoam", qty: 60, unit: "BLOCK", price: 6.2 },
    { item: "greetingCard", qty: 150, unit: "PIECE", price: 0.75 },
    { item: "floralWire", qty: 3, unit: "PACK", price: 11.5 },
  ] },
  { supplier: "lingnan", date: d(2026, 12, 2), deliveryFee: 20, lines: [
    { item: "redRose", qty: 50, unit: "BUNCH", price: 58, raw: "卡罗拉", rawUnit: "扎" },
    { item: "pinkRose", qty: 20, unit: "BUNCH", price: 62 },
    { item: "lisianthus", qty: 15, unit: "BUNCH", price: 45 },
  ] },
  { supplier: "baiyun", date: d(2026, 12, 5), lines: [
    { item: "redRose", qty: 40, unit: "BUNCH", price: 32 },
    { item: "carnation", qty: 25, unit: "BUNCH", price: 33 },
    { item: "gyp", qty: 20, unit: "BUNCH", price: 20 },
    { item: "sunflower", qty: 10, unit: "BUNCH", price: 45 },
  ] },
  { supplier: "fangcun", date: d(2026, 12, 7), deliveryFee: 20, otherFee: 10, feesNote: "装卸费", lines: [
    { item: "lisianthus", qty: 20, unit: "BUNCH", price: 44 },
    { item: "eucalyptus", qty: 12, unit: "BUNCH", price: 23 },
    { item: "carnation", qty: 15, unit: "BUNCH", price: 32 },
  ] },
  { supplier: "huacai", date: d(2026, 12, 7), lines: [
    { item: "duplexPaper", qty: 10, unit: "PACK", price: 36 },
    { item: "koreanPaper", qty: 6, unit: "PACK", total: 258 },
  ] },
  { supplier: "lvyi", date: d(2026, 12, 8), lines: [
    { item: "satinRibbon", qty: 20, unit: "ROLL", price: 27 },
    { item: "floralFoam", qty: 80, unit: "BLOCK", price: 6.8 },
    { item: "greetingCard", qty: 200, unit: "PIECE", price: 0.8 },
    { item: "floralWire", qty: 4, unit: "PACK", price: 12 },
  ] },
];

// ---------- line math (mirrors the API logic) ----------

function buildLine(l, item) {
  const factor =
    l.unit === item.baseUnit ? 1 : (l.factor ?? item.defaultFactor);
  if (!factor || factor <= 0) {
    throw new Error(`Seed line has no conversion factor: ${l.item} ${l.unit}`);
  }
  const baseQuantity = r3(l.qty * factor);
  const lineTotal = l.price != null ? r2(l.qty * l.price) : r2(l.total);
  const unitPrice = l.price != null ? r4(l.price) : r4(lineTotal / l.qty);
  return {
    itemId: item.id,
    rawItemName: l.raw ?? null,
    rawUnit: l.rawUnit ?? null,
    quantity: l.qty,
    purchaseUnit: l.unit,
    conversionFactor: factor,
    baseQuantity,
    unitPrice,
    lineTotal,
    costPerBaseUnit: r4(lineTotal / baseQuantity),
  };
}

async function main() {
  // 1. subcategories (natural key: category + nameZh)
  const subcats = {};
  for (const s of SUBCATEGORIES) {
    let row = await prisma.subcategory.findFirst({
      where: { category: "SUPPLY", nameZh: s.nameZh },
    });
    if (!row) {
      row = await prisma.subcategory.create({
        data: { nameZh: s.nameZh, nameEn: s.nameEn, category: "SUPPLY" },
      });
    } else {
      row = await prisma.subcategory.update({
        where: { id: row.id },
        data: { nameEn: s.nameEn },
      });
    }
    subcats[s.key] = row;
  }

  // 2. suppliers (natural key: name)
  const suppliers = {};
  for (const s of SUPPLIERS) {
    let row = await prisma.supplier.findFirst({ where: { name: s.name } });
    const data = {
      name: s.name,
      nameEn: s.nameEn,
      type: s.type,
      phone: s.phone,
      notes: s.notes,
    };
    if (!row) {
      row = await prisma.supplier.create({ data });
    } else {
      row = await prisma.supplier.update({ where: { id: row.id }, data });
    }
    suppliers[s.key] = row;
  }

  // 3. items (natural key: nameZh + category)
  const items = {};
  for (const it of ITEMS) {
    let row = await prisma.item.findFirst({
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
      row = await prisma.item.create({ data });
    } else {
      row = await prisma.item.update({ where: { id: row.id }, data });
    }
    items[it.key] = row;
  }

  // 4. aliases (never steal an alias that already exists anywhere)
  let newAliases = 0;
  for (const it of ITEMS) {
    for (const a of it.aliases) {
      const aliasLower = a.trim().toLowerCase();
      const exists = await prisma.itemAlias.findUnique({
        where: { aliasLower },
      });
      if (exists) continue;
      await prisma.itemAlias.create({
        data: { itemId: items[it.key].id, alias: a.trim(), aliasLower },
      });
      newAliases++;
    }
  }

  // 5. remembered conversion factors (upsert on the unique triple)
  for (const [ik, sk, unit, factor] of FACTORS) {
    await prisma.conversionFactor.upsert({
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

  // 6. purchase orders — only while the table is empty (idempotent)
  const orderCount = await prisma.purchaseOrder.count();
  let createdOrders = 0;
  if (orderCount === 0) {
    for (const o of ORDERS) {
      const lines = o.lines.map((l) => buildLine(l, items[l.item]));
      const subtotal = r2(lines.reduce((sum, x) => sum + x.lineTotal, 0));
      await prisma.purchaseOrder.create({
        data: {
          supplierId: suppliers[o.supplier].id,
          orderDate: o.date,
          source: "MANUAL",
          deliveryFee: o.deliveryFee ?? 0,
          otherFee: o.otherFee ?? 0,
          feesNote: o.feesNote ?? null,
          subtotal,
          lines: { create: lines },
        },
      });
      createdOrders++;
    }
  }

  console.log("Seed complete:");
  console.log(`  subcategories: ${SUBCATEGORIES.length}`);
  console.log(`  suppliers: ${SUPPLIERS.length}`);
  console.log(`  items: ${ITEMS.length} (added ${newAliases} new aliases)`);
  console.log(`  conversion factors: ${FACTORS.length}`);
  if (createdOrders > 0) {
    console.log(
      `  purchase orders: created ${createdOrders} demo orders (~3 months)`
    );
  } else {
    console.log(
      "  purchase orders: skipped (orders already exist — demo data not duplicated)"
    );
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
