import { ApiError, handleRoute } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { getRecipeSuggester } from "@/lib/ai";
import { buildRecipeDraft } from "@/lib/recipe-draft";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/variants/[id]/suggest-recipe — AI recipe DRAFT for one variant.
// Reads the product's website image/title/description and the shop's
// material list, returns pre-filled editor rows. NOTHING is saved here:
// the draft only lives in the editor until the owner presses Save.
export async function POST(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const variant = await prisma.productVariant.findUnique({
      where: { id: Number(id) },
      include: { product: { include: { photo: true } } },
    });
    if (!variant) throw new ApiError(404, "NOT_FOUND");

    const items = await prisma.item.findMany({
      where: { isActive: true },
      include: { aliases: true },
      orderBy: [{ id: "asc" }],
    });

    const suggester = getRecipeSuggester();
    const suggestion = await suggester.suggest({
      productTitle: [variant.product.nameEn, variant.product.nameZh].filter(Boolean).join(" / ") || `#${variant.productId}`,
      variantTitle: variant.title,
      description: variant.product.description,
      imageUrl: variant.product.imageUrl ?? null,
      items: items.map((i) => ({
        id: i.id,
        nameZh: i.nameZh,
        nameEn: i.nameEn,
        category: i.category,
        baseUnit: i.baseUnit,
      })),
    });

    const draft = buildRecipeDraft(variant.title, suggestion, items);
    return Response.json({ ...draft, provider: suggester.name });
  });
}
