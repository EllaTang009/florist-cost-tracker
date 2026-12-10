import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { supplierCreateSchema } from "@/lib/validation";

export async function GET(request: Request) {
  return handleRoute(async () => {
    const includeInactive = new URL(request.url).searchParams.get("includeInactive") === "1";
    const suppliers = await prisma.supplier.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    });
    return Response.json({ suppliers });
  });
}

export async function POST(request: Request) {
  return handleRoute(async () => {
    const parsed = supplierCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const { nameEn, phone, notes, ...rest } = parsed.data;
    const supplier = await prisma.supplier.create({
      data: { ...rest, nameEn: nameEn || null, phone: phone || null, notes: notes || null },
    });
    return Response.json({ supplier }, { status: 201 });
  });
}
