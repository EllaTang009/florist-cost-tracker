import { prisma } from "@/lib/prisma";
import { handleRoute } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };

// Deleting a wastage entry restores the stock (book stock is recomputed).
export async function DELETE(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    await prisma.wastage.delete({ where: { id: Number(id) } });
    return Response.json({ ok: true });
  });
}
