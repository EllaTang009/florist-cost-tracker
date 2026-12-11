import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { productInputSchema } from "@/lib/validation";
import { createProduct, toProductDTO, variantCostRows } from "@/lib/product-service";
import { listNewOnWebsite, maxLastSynced } from "@/lib/shopify";

// GET /api/products — tracked products with their variants, each variant's
// recipe cost priced at the current average item costs, plus the "New on
// website" list and the last sync time.
export async function GET() {
  return handleRoute(async () => {
    const products = await prisma.product.findMany({
      include: {
        variants: {
          include: { lines: { include: { item: true } } },
          orderBy: [{ id: "asc" }],
        },
        photo: true,
      },
      orderBy: [{ isActive: "desc" }, { id: "asc" }],
    });
    const costs = await variantCostRows(prisma);
    const rows = products.map((p) => {
      const dto = toProductDTO(p);
      return {
        ...dto,
        variants: dto.variants.map((v) => {
          const c = costs.get(v.id);
          return {
            ...v,
            recipeCost: c?.recipeCost ?? null,
            margin: c?.margin ?? null,
            marginPct: c?.marginPct ?? null,
            needsRecipe: v.lines.length === 0,
            missingItems: c?.missing ?? [],
          };
        }),
      };
    });
    return Response.json({
      products: rows,
      newOnWebsite: await listNewOnWebsite(prisma),
      lastSyncedAt: (await maxLastSynced(prisma))?.toISOString() ?? null,
    });
  });
}

export async function POST(request: Request) {
  return handleRoute(async () => {
    const parsed = productInputSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const product = await createProduct(parsed.data);
    return Response.json({ product: toProductDTO(product) }, { status: 201 });
  });
}
