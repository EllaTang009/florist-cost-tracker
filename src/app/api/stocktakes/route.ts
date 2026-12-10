import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { stocktakeCreateSchema } from "@/lib/validation";
import { createStocktake } from "@/lib/stocktake-service";

// GET /api/stocktakes — history (newest first, with loss totals).
export async function GET() {
  return handleRoute(async () => {
    const takes = await prisma.stocktake.findMany({
      include: { lines: true },
      orderBy: [{ takeDate: "desc" }, { id: "desc" }],
    });
    const rows = takes.map((t) => ({
      id: t.id,
      takeDate: t.takeDate,
      status: t.status,
      note: t.note,
      lineCount: t.lines.length,
      loss: t.lines.reduce((sum, l) => sum + (Number(l.diffQty) < 0 ? Number(l.costBase) : 0), 0),
      gain: t.lines.reduce((sum, l) => sum + (Number(l.diffQty) > 0 ? -Number(l.diffQty) * Number(l.costPerUnit) : 0), 0),
    }));
    return Response.json({ stocktakes: rows });
  });
}

// POST /api/stocktakes — start a draft count.
export async function POST(request: Request) {
  return handleRoute(async () => {
    const parsed = stocktakeCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const stocktake = await createStocktake(parsed.data);
    return Response.json({ stocktake }, { status: 201 });
  });
}
