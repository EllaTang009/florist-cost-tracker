import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { aliasCreateSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const itemId = Number(id);
    const parsed = aliasCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "ALIAS_REQUIRED");
    const alias = parsed.data.alias;
    if (!alias) throw new ApiError(400, "ALIAS_REQUIRED");

    const item = await prisma.item.findUnique({ where: { id: itemId } });
    if (!item) throw new ApiError(404, "NOT_FOUND");

    const conflict = await prisma.itemAlias.findUnique({
      where: { aliasLower: alias.toLowerCase() },
    });
    if (conflict) {
      if (conflict.itemId === itemId) {
        // same alias on the same item — treat as success (idempotent)
        return Response.json({ alias: conflict }, { status: 200 });
      }
      throw new ApiError(409, "ALIAS_TAKEN", { alias: conflict.alias });
    }

    const created = await prisma.itemAlias.create({
      data: { itemId, alias, aliasLower: alias.toLowerCase() },
    });
    return Response.json({ alias: created }, { status: 201 });
  });
}
