// Book stock + weighted average cost, derived from the movement tables on
// every read (single source of truth — nothing to keep in sync):
//
//   stock    = purchased − sold − wasted + stocktake adjustments
//   avgCost  = Σ lineTotalBase ÷ Σ baseQuantity   (all purchases of the item)
//
// The average only moves when new purchases land (sales and wastage consume
// at the current average without changing it); snapshots on sale/wastage/
// stocktake lines freeze the number at record time. Stock may go negative
// (usually a missing purchase) — allowed and highlighted.
import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";

export type StockRow = {
  itemId: number;
  nameZh: string | null;
  nameEn: string | null;
  category: "FLOWER" | "SUPPLY";
  baseUnit: string;
  purchased: number;
  sold: number;
  wasted: number;
  adjusted: number; // Σ confirmed stocktake diffs
  stock: number;
  avgCost: number | null;
  value: number; // stock × avgCost (negative stock → negative value)
  lowStockThreshold: number | null;
  lastStocktake: string | null; // YYYY-MM-DD of the last confirmed count
  // Provenance of avgCost (trace a wrong price back to its purchase order):
  purchaseCount: number; // number of purchase LINES behind the average
  lastPurchaseDate: string | null; // YYYY-MM-DD of the most recent line
  lastSupplierName: string | null; // supplier of that most recent line
  lastSupplierNameEn: string | null;
};

const num = (v: unknown): number => Number(v ?? 0);

export async function stockRows(
  prisma: PrismaClient,
  filters?: { category?: string; itemId?: number }
): Promise<StockRow[]> {
  const categoryFilter = filters?.category
    ? Prisma.sql`AND i."category"::text = ${filters.category}`
    : Prisma.empty;
  const itemFilter = filters?.itemId
    ? Prisma.sql`AND i."id" = ${filters.itemId}`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT i."id", i."nameZh", i."nameEn", i."category", i."baseUnit", i."lowStockThreshold",
      COALESCE(p.qty, 0)   AS "purchased",
      COALESCE(s.qty, 0)   AS "sold",
      COALESCE(w.qty, 0)   AS "wasted",
      COALESCE(adj.diff, 0) AS "adjusted",
      COALESCE(c.spend, 0) AS "spend",
      lst.last_date        AS "lastStocktake",
      COALESCE(pm.cnt, 0)  AS "cnt",
      pm.last_date         AS "last_purchase_date",
      ls.sup_name          AS "sup_name",
      ls.sup_name_en       AS "sup_name_en"
    FROM "items" i
    LEFT JOIN (SELECT pl."itemId" iid, SUM(pl."baseQuantity") qty
               FROM "purchase_lines" pl GROUP BY pl."itemId") p ON p.iid = i."id"
    LEFT JOIN (SELECT sl."itemId" iid, SUM(sl.quantity) qty
               FROM "sale_lines" sl GROUP BY sl."itemId") s ON s.iid = i."id"
    LEFT JOIN (SELECT wa."itemId" iid, SUM(wa.quantity) qty
               FROM "wastages" wa GROUP BY wa."itemId") w ON w.iid = i."id"
    LEFT JOIN (SELECT stl."itemId" iid, SUM(stl."diffQty") diff
               FROM "stocktake_lines" stl
               JOIN "stocktakes" st ON st."id" = stl."stocktakeId"
               WHERE st."status" = 'CONFIRMED'
               GROUP BY stl."itemId") adj ON adj.iid = i."id"
    LEFT JOIN (SELECT pl."itemId" iid, SUM(pl."lineTotalBase") spend
               FROM "purchase_lines" pl GROUP BY pl."itemId") c ON c.iid = i."id"
    LEFT JOIN (SELECT stl."itemId" iid, MAX(st."takeDate") last_date
               FROM "stocktake_lines" stl
               JOIN "stocktakes" st ON st."id" = stl."stocktakeId"
               WHERE st."status" = 'CONFIRMED'
               GROUP BY stl."itemId") lst ON lst.iid = i."id"
    LEFT JOIN (SELECT pl."itemId" iid, COUNT(*) cnt, MAX(po."orderDate") last_date
               FROM "purchase_lines" pl
               JOIN "purchase_orders" po ON po."id" = pl."orderId"
               GROUP BY pl."itemId") pm ON pm.iid = i."id"
    LEFT JOIN LATERAL (
      SELECT s."name" AS sup_name, s."nameEn" AS sup_name_en
      FROM "purchase_lines" pl2
      JOIN "purchase_orders" po2 ON po2."id" = pl2."orderId"
      JOIN "suppliers" s ON s."id" = po2."supplierId"
      WHERE pl2."itemId" = i."id"
      ORDER BY po2."orderDate" DESC, po2."id" DESC, pl2."id" DESC
      LIMIT 1
    ) ls ON TRUE
    WHERE TRUE ${categoryFilter} ${itemFilter}
    ORDER BY i."category" ASC, i."nameZh" ASC NULLS LAST, i."nameEn" ASC
  `;

  return rows.map((r) => {
    const purchased = num(r.purchased);
    const sold = num(r.sold);
    const wasted = num(r.wasted);
    const adjusted = num(r.adjusted);
    const stock = purchased - sold - wasted + adjusted;
    const avgCost = purchased > 0 ? num(r.spend) / purchased : null;
    return {
      itemId: num(r.id),
      nameZh: (r.nameZh as string | null) ?? null,
      nameEn: (r.nameEn as string | null) ?? null,
      category: r.category as "FLOWER" | "SUPPLY",
      baseUnit: String(r.baseUnit),
      purchased,
      sold,
      wasted,
      adjusted,
      stock,
      avgCost,
      value: avgCost != null ? stock * avgCost : 0,
      lowStockThreshold:
        r.lowStockThreshold != null ? num(r.lowStockThreshold) : null,
      lastStocktake: r.lastStocktake
        ? new Date(r.lastStocktake as string).toISOString().slice(0, 10)
        : null,
      purchaseCount: num(r.cnt),
      lastPurchaseDate: r.last_purchase_date
        ? new Date(r.last_purchase_date as string).toISOString().slice(0, 10)
        : null,
      lastSupplierName: (r.sup_name as string | null) ?? null,
      lastSupplierNameEn: (r.sup_name_en as string | null) ?? null,
    };
  });
}

// Stock + average cost for ONE item (sale/wastage/stocktake flows).
export async function itemStockInfo(
  prisma: PrismaClient,
  itemId: number
): Promise<{ stock: number; avgCost: number | null }> {
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT
      COALESCE(p.qty, 0)    AS "purchased",
      COALESCE(s.qty, 0)    AS "sold",
      COALESCE(w.qty, 0)    AS "wasted",
      COALESCE(adj.diff, 0) AS "adjusted",
      COALESCE(c.spend, 0)  AS "spend"
    FROM (SELECT ${itemId}::int AS id) one
    LEFT JOIN (SELECT pl."itemId" iid, SUM(pl."baseQuantity") qty
               FROM "purchase_lines" pl WHERE pl."itemId" = ${itemId}
               GROUP BY pl."itemId") p ON TRUE
    LEFT JOIN (SELECT sl."itemId" iid, SUM(sl.quantity) qty
               FROM "sale_lines" sl WHERE sl."itemId" = ${itemId}
               GROUP BY sl."itemId") s ON TRUE
    LEFT JOIN (SELECT wa."itemId" iid, SUM(wa.quantity) qty
               FROM "wastages" wa WHERE wa."itemId" = ${itemId}
               GROUP BY wa."itemId") w ON TRUE
    LEFT JOIN (SELECT stl."itemId" iid, SUM(stl."diffQty") diff
               FROM "stocktake_lines" stl
               JOIN "stocktakes" st ON st."id" = stl."stocktakeId"
               WHERE st."status" = 'CONFIRMED' AND stl."itemId" = ${itemId}
               GROUP BY stl."itemId") adj ON TRUE
    LEFT JOIN (SELECT pl."itemId" iid, SUM(pl."lineTotalBase") spend
               FROM "purchase_lines" pl WHERE pl."itemId" = ${itemId}
               GROUP BY pl."itemId") c ON TRUE
  `;
  const r = rows[0] ?? {};
  const purchased = num(r.purchased);
  const stock = purchased - num(r.sold) - num(r.wasted) + num(r.adjusted);
  return { stock, avgCost: purchased > 0 ? num(r.spend) / purchased : null };
}
