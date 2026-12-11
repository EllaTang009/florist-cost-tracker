import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { productUpdateSchema } from "@/lib/validation";
import { toProductDTO, updateProduct } from "@/lib/product-service";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const product = await prisma.product.findUnique({
      where: { id: Number(id) },
      include: {
        variants: {
          include: { lines: { include: { item: true } } },
          orderBy: [{ id: "asc" }],
        },
        photo: true,
      },
    });
    if (!product) throw new ApiError(404, "NOT_FOUND");
    return Response.json({ product: toProductDTO(product) });
  });
}

export async function PUT(request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const parsed = productUpdateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const product = await updateProduct(Number(id), parsed.data);
    return Response.json({ product: toProductDTO(product) });
  });
}

// Products are never hard-deleted (sales reference them) — archive instead.
export async function DELETE(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const sales = await prisma.sale.count({ where: { productId: Number(id) } });
    if (sales > 0) {
      const product = await prisma.product.update({
        where: { id: Number(id) },
        data: { isActive: false },
        include: {
          variants: {
            include: { lines: { include: { item: true } } },
            orderBy: [{ id: "asc" }],
          },
          photo: true,
        },
      });
      return Response.json({ product: toProductDTO(product), archived: true });
    }
    await prisma.product.delete({ where: { id: Number(id) } });
    return Response.json({ ok: true });
  });
}
