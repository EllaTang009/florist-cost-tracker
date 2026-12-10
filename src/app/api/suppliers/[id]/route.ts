import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { supplierUpdateSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const parsed = supplierUpdateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const { nameEn, phone, notes, ...rest } = parsed.data;
    const supplier = await prisma.supplier.update({
      where: { id: Number(id) },
      data: {
        ...rest,
        ...(nameEn !== undefined ? { nameEn: nameEn || null } : {}),
        ...(phone !== undefined ? { phone: phone || null } : {}),
        ...(notes !== undefined ? { notes: notes || null } : {}),
      },
    });
    return Response.json({ supplier });
  });
}

// Referenced suppliers must not be hard-deleted: they are deactivated
// instead (the UI pickers hide inactive ones). Unreferenced ones are deleted.
export async function DELETE(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const supplierId = Number(id);
    const orderCount = await prisma.purchaseOrder.count({
      where: { supplierId },
    });
    if (orderCount > 0) {
      const supplier = await prisma.supplier.update({
        where: { id: supplierId },
        data: { isActive: false },
      });
      return Response.json({ supplier, softDeleted: true });
    }
    await prisma.supplier.delete({ where: { id: supplierId } });
    return Response.json({ softDeleted: false });
  });
}
