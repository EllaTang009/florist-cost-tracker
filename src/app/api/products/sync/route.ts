import { z } from "zod";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { shopUrl, syncWebsiteProducts } from "@/lib/shopify";

// POST /api/products/sync — sync with the shop website (Shopify
// products.json, read server-side; the browser never calls the website).
// Body: { ids?: string[] } — Shopify product ids selected for import.
// Always updates tracked products and refreshes "New on website"; the
// selected ids are imported in the same pass. If the website is
// unreachable, throws 502 SHOP_UNREACHABLE and keeps the existing data.
const bodySchema = z.object({
  ids: z.array(z.string()).optional(),
});

export async function POST(request: Request) {
  return handleRoute(async () => {
    const body = await readJson(request).catch(() => ({}));
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const result = await syncWebsiteProducts(prisma, { ids: parsed.data.ids });
    return Response.json(result);
  });
}

// GET reports the configured shop URL (shown in the UI hints).
export async function GET() {
  return handleRoute(async () => Response.json({ shopUrl: shopUrl() }));
}
