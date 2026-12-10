// Cost reports — ALL aggregation happens in the database (SQL sums over the
// stored base-currency values: lineTotalBase, baseQuantity, deliveryFeeBase,
// otherFeeBase, totalBase). The browser never loads whole orders.
//
// Month windows are [start, next month) on the purchase date (orderDate —
// a @db.Date column written as UTC-noon), NEVER the entry date (createdAt).
// Money arrives from pg as NUMERIC strings; every function converts to
// rounded numbers at the boundary so the API returns plain JSON.
// Pure helpers (monthWindow/shiftMonth/monthRange) are exercised by node --test.
import { Prisma, type PrismaClient } from "@prisma/client";
import type {
  ByCategoryReport,
  ByItemRow,
  BySupplierRow,
  ItemHistoryReport,
  MonthSummary,
  MonthTotals,
  TopFlowerRow,
  TrendRow,
} from "./types.ts";

// ---------- month helpers ----------

export function monthWindow(month: string): { start: string; end: string } {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  const y = m ? Number(m[1]) : NaN;
  const mo = m ? Number(m[2]) : NaN;
  if (!m || mo < 1 || mo > 12) throw new Error("month must be YYYY-MM");
  return {
    start: `${y}-${String(mo).padStart(2, "0")}-01`,
    end: mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, "0")}-01`,
  };
}

export function shiftMonth(month: string, delta: number): string {
  const { start } = monthWindow(month);
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
}

// Contiguous list of `count` months ENDING at endMonth (inclusive).
export function monthRange(endMonth: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftMonth(endMonth, i - (count - 1)));
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
export { num };

// ---------- shared aggregates ----------

async function orderTotals(
  prisma: PrismaClient,
  start: string,
  end: string
): Promise<{ total: number; fees: number; orders: number; ordersAI: number; ordersManual: number }> {
  const rows = await prisma.$queryRaw<{ orders: number; ai: number; manual: number; fees: string; total: string }[]>`
    SELECT COUNT(*)::int AS orders,
           COUNT(*) FILTER (WHERE "source" = 'AI')::int AS ai,
           COUNT(*) FILTER (WHERE "source" <> 'AI')::int AS manual,
           COALESCE(SUM("deliveryFeeBase" + "otherFeeBase"), 0) AS fees,
           COALESCE(SUM("totalBase"), 0) AS total
    FROM purchase_orders
    WHERE "orderDate" >= ${start}::date AND "orderDate" < ${end}::date`;
  const r = rows[0];
  return {
    total: num(r?.total),
    fees: num(r?.fees),
    orders: num(r?.orders),
    ordersAI: num(r?.ai),
    ordersManual: num(r?.manual),
  };
}

async function categorySpend(
  prisma: PrismaClient,
  start: string,
  end: string
): Promise<{ flower: number; supply: number }> {
  const rows = await prisma.$queryRaw<{ category: string; spend: string }[]>`
    SELECT i.category, COALESCE(SUM(l."lineTotalBase"), 0) AS spend
    FROM purchase_lines l
    JOIN purchase_orders o ON o.id = l."orderId"
    JOIN items i ON i.id = l."itemId"
    WHERE o."orderDate" >= ${start}::date AND o."orderDate" < ${end}::date
    GROUP BY i.category`;
  const flower = rows.find((r) => r.category === "FLOWER");
  const supply = rows.find((r) => r.category === "SUPPLY");
  return { flower: num(flower?.spend), supply: num(supply?.spend) };
}

// ---------- dashboard ----------

async function topFlowers(
  prisma: PrismaClient,
  start: string,
  end: string,
  limit: number
): Promise<TopFlowerRow[]> {
  const rows = await prisma.$queryRaw<{ id: number; nameZh: string | null; nameEn: string | null; spend: string; qty: string }[]>`
    SELECT i.id, i."nameZh", i."nameEn",
           COALESCE(SUM(l."lineTotalBase"), 0) AS spend,
           COALESCE(SUM(l."baseQuantity"), 0) AS qty
    FROM purchase_lines l
    JOIN purchase_orders o ON o.id = l."orderId"
    JOIN items i ON i.id = l."itemId"
    WHERE o."orderDate" >= ${start}::date AND o."orderDate" < ${end}::date
      AND i.category = 'FLOWER'
    GROUP BY i.id, i."nameZh", i."nameEn"
    ORDER BY spend DESC
    LIMIT ${limit}`;
  return rows.map((r) => {
    const spend = num(r.spend);
    const qty = num(r.qty);
    return { itemId: r.id, nameZh: r.nameZh, nameEn: r.nameEn, spend, qty, avg: qty > 0 ? spend / qty : 0 };
  });
}

// Sales side for a month window: revenue, COGS (per-sale snapshots),
// recorded wastage cost and confirmed stocktake loss (shortfalls only).
async function salesTotals(
  prisma: PrismaClient,
  start: string,
  end: string
): Promise<{ revenue: number; cogs: number; wastageCost: number; stocktakeLoss: number }> {
  const [sales, wast, loss] = await Promise.all([
    prisma.$queryRaw<{ revenue: string | null; cogs: string | null }[]>`
      SELECT COALESCE(SUM("revenue"), 0) AS revenue, COALESCE(SUM("cogs"), 0) AS cogs
      FROM sales
      WHERE "saleDate" >= ${start}::date AND "saleDate" < ${end}::date`,
    prisma.$queryRaw<{ cost: string | null }[]>`
      SELECT COALESCE(SUM("costBase"), 0) AS cost
      FROM wastages
      WHERE "wasteDate" >= ${start}::date AND "wasteDate" < ${end}::date`,
    prisma.$queryRaw<{ cost: string | null }[]>`
      SELECT COALESCE(SUM(stl."costBase"), 0) AS cost
      FROM stocktake_lines stl
      JOIN stocktakes st ON st."id" = stl."stocktakeId"
      WHERE st."status" = 'CONFIRMED'
        AND stl."diffQty" < 0
        AND st."takeDate" >= ${start}::date AND st."takeDate" < ${end}::date`,
  ]);
  return {
    revenue: num(sales[0]?.revenue),
    cogs: num(sales[0]?.cogs),
    wastageCost: num(wast[0]?.cost),
    stocktakeLoss: num(loss[0]?.cost),
  };
}

function withProfit(t: Omit<MonthTotals, "grossProfit" | "marginPct">): MonthTotals {
  const grossProfit = t.revenue - t.cogs;
  return {
    ...t,
    grossProfit,
    marginPct: t.revenue > 0 ? (grossProfit / t.revenue) * 100 : null,
  };
}

export async function monthSummary(prisma: PrismaClient, month: string): Promise<MonthSummary> {
  const { start, end } = monthWindow(month);
  const prev = monthWindow(shiftMonth(month, -1));
  const [totals, cats, tops, prevTotals, prevCats, sales, prevSales] = await Promise.all([
    orderTotals(prisma, start, end),
    categorySpend(prisma, start, end),
    topFlowers(prisma, start, end, 5),
    orderTotals(prisma, prev.start, prev.end),
    categorySpend(prisma, prev.start, prev.end),
    salesTotals(prisma, start, end),
    salesTotals(prisma, prev.start, prev.end),
  ]);
  const thisMonth = withProfit({ ...totals, ...cats, ...sales });
  const prevMonth = withProfit({ ...prevTotals, ...prevCats, ...prevSales });
  return {
    month: { ...thisMonth, topFlowers: tops },
    prevMonth,
    changePct:
      prevMonth.total > 0
        ? ((thisMonth.total - prevMonth.total) / prevMonth.total) * 100
        : null,
  };
}

// ---------- by item ----------

export async function spendByItem(
  prisma: PrismaClient,
  start: string,
  end: string,
  filters: { category?: string; subcategoryId?: number } = {}
): Promise<ByItemRow[]> {
  const rows = await prisma.$queryRaw<{
    id: number;
    nameZh: string | null;
    nameEn: string | null;
    baseUnit: string;
    category: string;
    subcategoryId: number | null;
    subNameZh: string | null;
    subNameEn: string | null;
    qty: string;
    spend: string;
    spendCny: string;
    purchases: number;
  }[]>`
    SELECT i.id, i."nameZh", i."nameEn", i."baseUnit", i.category,
           sc.id AS "subcategoryId", sc."nameZh" AS "subNameZh", sc."nameEn" AS "subNameEn",
           COALESCE(SUM(l."baseQuantity"), 0) AS qty,
           COALESCE(SUM(l."lineTotalBase"), 0) AS spend,
           COALESCE(SUM(CASE WHEN o.currency = 'CNY' THEN l."lineTotal" ELSE 0 END), 0) AS "spendCny",
           COUNT(DISTINCT o.id)::int AS purchases
    FROM purchase_lines l
    JOIN purchase_orders o ON o.id = l."orderId"
    JOIN items i ON i.id = l."itemId"
    LEFT JOIN subcategories sc ON sc.id = i."subcategoryId"
    WHERE o."orderDate" >= ${start}::date AND o."orderDate" < ${end}::date
      ${filters.category ? Prisma.sql`AND i.category = ${filters.category}::"ItemCategory"` : Prisma.empty}
      ${filters.subcategoryId != null ? Prisma.sql`AND i."subcategoryId" = ${filters.subcategoryId}` : Prisma.empty}
    GROUP BY i.id, i."nameZh", i."nameEn", i."baseUnit", i.category, sc.id, sc."nameZh", sc."nameEn"
    ORDER BY spend DESC`;
  return rows.map((r) => {
    const spend = num(r.spend);
    const qty = num(r.qty);
    return {
      itemId: r.id,
      nameZh: r.nameZh,
      nameEn: r.nameEn,
      baseUnit: r.baseUnit,
      category: r.category,
      subcategoryId: r.subcategoryId,
      subcategoryNameZh: r.subNameZh,
      subcategoryNameEn: r.subNameEn,
      qty,
      spend,
      spendCny: num(r.spendCny),
      purchases: r.purchases,
      avg: qty > 0 ? spend / qty : 0,
    };
  });
}

// ---------- by category / subcategory ----------

export async function spendByCategory(
  prisma: PrismaClient,
  start: string,
  end: string
): Promise<ByCategoryReport> {
  const [cats, feesAndTotal, subRows, sales] = await Promise.all([
    categorySpend(prisma, start, end),
    orderTotals(prisma, start, end),
    prisma.$queryRaw<{ id: number | null; nameZh: string | null; nameEn: string | null; spend: string }[]>`
      SELECT sc.id, sc."nameZh", sc."nameEn", COALESCE(SUM(l."lineTotalBase"), 0) AS spend
      FROM purchase_lines l
      JOIN purchase_orders o ON o.id = l."orderId"
      JOIN items i ON i.id = l."itemId"
      LEFT JOIN subcategories sc ON sc.id = i."subcategoryId"
      WHERE o."orderDate" >= ${start}::date AND o."orderDate" < ${end}::date
        AND i.category = 'SUPPLY'
      GROUP BY sc.id, sc."nameZh", sc."nameEn"
      ORDER BY spend DESC`,
    salesTotals(prisma, start, end),
  ]);
  return {
    flower: cats.flower,
    supply: cats.supply,
    fees: feesAndTotal.fees,
    total: feesAndTotal.total,
    wastageCost: sales.wastageCost,
    stocktakeLoss: sales.stocktakeLoss,
    subcategories: subRows.map((r) => ({
      id: r.id,
      nameZh: r.nameZh,
      nameEn: r.nameEn,
      spend: num(r.spend),
    })),
  };
}

// ---------- by supplier ----------

export async function spendBySupplier(
  prisma: PrismaClient,
  start: string,
  end: string
): Promise<BySupplierRow[]> {
  const [orderRows, savingRows] = await Promise.all([
    prisma.$queryRaw<{ id: number; name: string | null; nameEn: string | null; spend: string; spendCny: string; orders: number }[]>`
      SELECT s.id, s.name, s."nameEn",
             COALESCE(SUM(o."totalBase"), 0) AS spend,
             COALESCE(SUM(CASE WHEN o.currency = 'CNY' THEN o.subtotal + o."deliveryFee" + o."otherFee" ELSE 0 END), 0) AS "spendCny",
             COUNT(*)::int AS orders
      FROM purchase_orders o
      JOIN suppliers s ON s.id = o."supplierId"
      WHERE o."orderDate" >= ${start}::date AND o."orderDate" < ${end}::date
      GROUP BY s.id, s.name, s."nameEn"`,
    prisma.$queryRaw<{ supplierId: number; savings: string }[]>`
      SELECT o."supplierId", COALESCE(SUM((l."listPrice" - l."unitPrice") * l.quantity * o."exchangeRateToBase"), 0) AS savings
      FROM purchase_lines l
      JOIN purchase_orders o ON o.id = l."orderId"
      WHERE o."orderDate" >= ${start}::date AND o."orderDate" < ${end}::date
        AND l."listPrice" IS NOT NULL
      GROUP BY o."supplierId"`,
  ]);
  const grand = orderRows.reduce((acc, r) => acc + num(r.spend), 0);
  const savingsBy = new Map(savingRows.map((r) => [r.supplierId, num(r.savings)]));
  return orderRows
    .map((r) => ({
      supplierId: r.id,
      name: r.name,
      nameEn: r.nameEn,
      spend: num(r.spend),
      spendCny: num(r.spendCny),
      orders: r.orders,
      savings: savingsBy.get(r.id) ?? 0,
      share: grand > 0 ? (num(r.spend) / grand) * 100 : 0,
    }))
    .sort((a, b) => b.spend - a.spend);
}

// ---------- trend (stacked monthly totals) ----------

export async function trend(
  prisma: PrismaClient,
  months: number,
  endMonth: string
): Promise<TrendRow[]> {
  const list = monthRange(endMonth, Math.min(Math.max(months, 1), 24));
  const first = monthWindow(list[0]).start;
  const last = monthWindow(endMonth).end;
  const [lineRows, feeRows] = await Promise.all([
    prisma.$queryRaw<{ month: string; category: string; spend: string }[]>`
      SELECT to_char(o."orderDate", 'YYYY-MM') AS month, i.category, COALESCE(SUM(l."lineTotalBase"), 0) AS spend
      FROM purchase_lines l
      JOIN purchase_orders o ON o.id = l."orderId"
      JOIN items i ON i.id = l."itemId"
      WHERE o."orderDate" >= ${first}::date AND o."orderDate" < ${last}::date
      GROUP BY 1, 2`,
    prisma.$queryRaw<{ month: string; fees: string }[]>`
      SELECT to_char(o."orderDate", 'YYYY-MM') AS month,
             COALESCE(SUM(o."deliveryFeeBase" + o."otherFeeBase"), 0) AS fees
      FROM purchase_orders o
      WHERE o."orderDate" >= ${first}::date AND o."orderDate" < ${last}::date
      GROUP BY 1`,
  ]);
  const flowerBy = new Map<string, number>();
  const supplyBy = new Map<string, number>();
  for (const r of lineRows) {
    (r.category === "FLOWER" ? flowerBy : supplyBy).set(r.month, num(r.spend));
  }
  const feesBy = new Map(feeRows.map((r) => [r.month, num(r.fees)]));
  // every month in the series is present — empty months show 0, not gaps
  return list.map((month) => {
    const flower = flowerBy.get(month) ?? 0;
    const supply = supplyBy.get(month) ?? 0;
    const fees = feesBy.get(month) ?? 0;
    return { month, flower, supply, fees, total: flower + supply + fees };
  });
}

// ---------- cost-per-base-unit history for one item ----------

export async function itemHistory(
  prisma: PrismaClient,
  itemId: number,
  months: number,
  endMonth: string
): Promise<ItemHistoryReport | null> {
  const item = await prisma.item.findUnique({
    where: { id: itemId },
    select: { id: true, nameZh: true, nameEn: true, baseUnit: true },
  });
  if (!item) return null;
  const list = monthRange(endMonth, Math.min(Math.max(months, 1), 24));
  const first = monthWindow(list[0]).start;
  const last = monthWindow(endMonth).end;

  const [monthRows, supplierRows] = await Promise.all([
    prisma.$queryRaw<{ month: string; qty: string; spend: string; qtyCny: string; spendCny: string }[]>`
      SELECT to_char(o."orderDate", 'YYYY-MM') AS month,
             COALESCE(SUM(l."baseQuantity"), 0) AS qty,
             COALESCE(SUM(l."lineTotalBase"), 0) AS spend,
             COALESCE(SUM(CASE WHEN o.currency = 'CNY' THEN l."baseQuantity" ELSE 0 END), 0) AS "qtyCny",
             COALESCE(SUM(CASE WHEN o.currency = 'CNY' THEN l."lineTotal" ELSE 0 END), 0) AS "spendCny"
      FROM purchase_lines l
      JOIN purchase_orders o ON o.id = l."orderId"
      WHERE l."itemId" = ${itemId}
        AND o."orderDate" >= ${first}::date AND o."orderDate" < ${last}::date
      GROUP BY 1`,
    prisma.$queryRaw<{
      supplierId: number;
      name: string | null;
      nameEn: string | null;
      orders: number;
      qty: string;
      spend: string;
      qtyCny: string;
      spendCny: string;
    }[]>`
      SELECT o."supplierId", s.name, s."nameEn", COUNT(DISTINCT o.id)::int AS orders,
             COALESCE(SUM(l."baseQuantity"), 0) AS qty,
             COALESCE(SUM(l."lineTotalBase"), 0) AS spend,
             COALESCE(SUM(CASE WHEN o.currency = 'CNY' THEN l."baseQuantity" ELSE 0 END), 0) AS "qtyCny",
             COALESCE(SUM(CASE WHEN o.currency = 'CNY' THEN l."lineTotal" ELSE 0 END), 0) AS "spendCny"
      FROM purchase_lines l
      JOIN purchase_orders o ON o.id = l."orderId"
      JOIN suppliers s ON s.id = o."supplierId"
      WHERE l."itemId" = ${itemId}
        AND o."orderDate" >= ${first}::date AND o."orderDate" < ${last}::date
      GROUP BY o."supplierId", s.name, s."nameEn"`,
  ]);

  const avgOf = (spend: number, qty: number): number => (qty > 0 ? spend / qty : 0);

  return {
    item,
    // only months with purchases are listed (the chart zero-fills separately)
    months: monthRows
      .map((r) => {
        const qty = num(r.qty);
        const spend = num(r.spend);
        const qtyCny = num(r.qtyCny);
        const spendCny = num(r.spendCny);
        return {
          month: r.month,
          qty,
          spend,
          avg: avgOf(spend, qty),
          avgCny: qtyCny > 0 ? avgOf(spendCny, qtyCny) : null,
        };
      })
      .sort((a, b) => (a.month < b.month ? -1 : 1)),
    suppliers: supplierRows
      .map((r) => {
        const qty = num(r.qty);
        const spend = num(r.spend);
        const qtyCny = num(r.qtyCny);
        const spendCny = num(r.spendCny);
        return {
          supplierId: r.supplierId,
          name: r.name,
          nameEn: r.nameEn,
          orders: r.orders,
          qty,
          spend,
          avg: avgOf(spend, qty),
          avgCny: qtyCny > 0 ? avgOf(spendCny, qtyCny) : null,
        };
      })
      .sort((a, b) => b.spend - a.spend),
  };
}
