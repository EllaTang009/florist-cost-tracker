import { prisma } from "@/lib/prisma";
import { handleRoute } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };

// Deleting a sale restores its consumed stock automatically — book stock is
// always recomputed from the movement tables.
export async function DELETE(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    await prisma.sale.delete({ where: { id: Number(id) } });
    return Response.json({ ok: true });
  });
}
