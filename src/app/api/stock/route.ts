import { handleRoute } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { stockRows } from "@/lib/stock";

// GET /api/stock?category=&itemId= — per-item book stock, average cost,
// stock value, low-stock threshold and the last confirmed stocktake date.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const params = new URL(request.url).searchParams;
    const category = params.get("category") ?? undefined;
    const itemId = params.get("itemId");
    const rows = await stockRows(prisma, {
      ...(category === "FLOWER" || category === "SUPPLY" ? { category } : {}),
      ...(itemId ? { itemId: Number(itemId) } : {}),
    });
    return Response.json({ rows });
  });
}
