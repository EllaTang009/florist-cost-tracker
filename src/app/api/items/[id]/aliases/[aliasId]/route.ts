import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute } from "@/lib/api";

type Ctx = { params: Promise<{ id: string; aliasId: string }> };

export async function DELETE(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id, aliasId } = await ctx.params;
    const alias = await prisma.itemAlias.findUnique({
      where: { id: Number(aliasId) },
    });
    if (!alias || alias.itemId !== Number(id)) throw new ApiError(404, "NOT_FOUND");
    await prisma.itemAlias.delete({ where: { id: alias.id } });
    return Response.json({ ok: true });
  });
}
