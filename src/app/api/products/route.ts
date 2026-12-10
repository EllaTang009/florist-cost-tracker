import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { productInputSchema } from "@/lib/validation";
import { createProduct, productCostRows, toProductDTO } from "@/lib/product-service";

const includeAll = { lines: { include: { item: true } }, photo: true } as const;

// GET /api/products — list with recipe cost priced at current average costs.
export async function GET() {
  return handleRoute(async () => {
    const products = await prisma.product.findMany({
      include: includeAll,
      orderBy: [{ isActive: "desc" }, { id: "asc" }],
    });
    const costs = await productCostRows(prisma);
    const rows = products.map((p) => {
      const c = costs.get(p.id);
      return {
        ...toProductDTO(p),
        recipeCost: c?.recipeCost ?? null,
        margin: c?.margin ?? null,
        marginPct: c?.marginPct ?? null,
      };
    });
    return Response.json({ products: rows });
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
