import { ApiError, handleRoute } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { num } from "@/lib/reports";
import type { ByProductRow } from "@/lib/types";

// GET /api/reports/by-product?from=&to= — profit per product over a range:
// revenue, COGS (snapshotted per sale), profit and margin %.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const params = new URL(request.url).searchParams;
    const from = params.get("from");
    const to = params.get("to");
    if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      throw new ApiError(400, "VALIDATION");
    }
    // to is inclusive: move to the end of that day
    const [y, m, d] = to.split("-").map(Number);
    const toExcl = new Date(Date.UTC(y, m - 1, d + 1, 12));
    const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT s."productId" AS "productId", p."nameZh" AS "nameZh", p."nameEn" AS "nameEn",
        SUM(s.quantity)   AS qty,
        SUM(s.revenue)    AS revenue,
        SUM(s.cogs)       AS cogs
      FROM "sales" s
      JOIN "products" p ON p."id" = s."productId"
      WHERE s."saleDate" >= ${new Date(`${from}T12:00:00Z`)}
        AND s."saleDate" < ${toExcl}
      GROUP BY s."productId", p."nameZh", p."nameEn"
      ORDER BY SUM(s.revenue) DESC NULLS LAST
    `;
    const out: ByProductRow[] = rows.map((r) => {
      const revenue = num(r.revenue);
      const cogs = num(r.cogs);
      const profit = revenue - cogs;
      return {
        productId: num(r.productId),
        nameZh: (r.nameZh as string | null) ?? null,
        nameEn: (r.nameEn as string | null) ?? null,
        qty: num(r.qty),
        revenue,
        cogs,
        profit,
        marginPct: revenue > 0 ? (profit / revenue) * 100 : null,
      };
    });
    return Response.json({ rows: out });
  });
}
