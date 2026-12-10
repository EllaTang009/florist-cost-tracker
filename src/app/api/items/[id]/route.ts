import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { itemUpdateSchema } from "@/lib/validation";
import { assertAliasesFree, normalizeAliases, validateItemPayload } from "../route";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const item = await prisma.item.findUnique({
      where: { id: Number(id) },
      include: {
        subcategory: true,
        aliases: { orderBy: { id: "asc" } },
        conversionFactors: { include: { supplier: true } },
      },
    });
    if (!item) throw new ApiError(404, "NOT_FOUND");
    return Response.json({ item });
  });
}

export async function PATCH(request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const itemId = Number(id);
    const parsed = itemUpdateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const { aliases, isActive, ...rest } = parsed.data;

    const existing = await prisma.item.findUnique({ where: { id: itemId } });
    if (!existing) throw new ApiError(404, "NOT_FOUND");

    // Merge the partial update over the stored item, then run the full
    // semantic validation (names, category/unit rules) on the result.
    // This keeps unspecified fields untouched on partial updates.
    const merged = {
      nameZh: rest.nameZh !== undefined ? rest.nameZh : existing.nameZh,
      nameEn: rest.nameEn !== undefined ? rest.nameEn : existing.nameEn,
      category: rest.category ?? existing.category,
      baseUnit: rest.baseUnit ?? existing.baseUnit,
      subcategoryId:
        rest.subcategoryId !== undefined ? rest.subcategoryId : existing.subcategoryId,
      defaultPurchaseUnit:
        rest.defaultPurchaseUnit !== undefined
          ? rest.defaultPurchaseUnit
          : existing.defaultPurchaseUnit,
      defaultConversionFactor:
        rest.defaultConversionFactor !== undefined
          ? rest.defaultConversionFactor
          : existing.defaultConversionFactor
            ? Number(existing.defaultConversionFactor)
            : null,
      notes: rest.notes !== undefined ? rest.notes : existing.notes,
    };
    const data = await validateItemPayload(merged);
    const update = { ...data, ...(isActive !== undefined ? { isActive } : {}) };

    if (aliases) {
      const cleaned = normalizeAliases(aliases);
      await assertAliasesFree(cleaned, itemId);
      const item = await prisma.item.update({
        where: { id: itemId },
        data: {
          ...update,
          aliases: {
            deleteMany: {},
            create: cleaned.map((a) => ({ alias: a, aliasLower: a.toLowerCase() })),
          },
        },
        include: { subcategory: true, aliases: true },
      });
      return Response.json({ item });
    }

    const item = await prisma.item.update({
      where: { id: itemId },
      data: update,
      include: { subcategory: true, aliases: true },
    });
    return Response.json({ item });
  });
}

// Referenced items must not be hard-deleted: they are deactivated instead.
export async function DELETE(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const itemId = Number(id);
    const lineCount = await prisma.purchaseLine.count({ where: { itemId } });
    if (lineCount > 0) {
      const item = await prisma.item.update({
        where: { id: itemId },
        data: { isActive: false },
      });
      return Response.json({ item, softDeleted: true });
    }
    await prisma.item.delete({ where: { id: itemId } });
    return Response.json({ softDeleted: false });
  });
}
