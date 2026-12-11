import { handleRoute } from "@/lib/api";
import { fetchCatalog, shopUrl } from "@/lib/shopify";

// GET /api/shop/catalog — the website's live catalog, mapped, for the
// import selection list. Server-side only (no browser fetch to the shop).
export async function GET() {
  return handleRoute(async () => {
    const catalog = await fetchCatalog();
    return Response.json({ shopUrl: shopUrl(), catalog });
  });
}
