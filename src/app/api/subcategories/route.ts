import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { subcategoryCreateSchema } from "@/lib/validation";

export async function GET() {
  return handleRoute(async () => {
    const subcategories = await prisma.subcategory.findMany({
      orderBy: [{ category: "asc" }, { nameZh: "asc" }],
      include: { _count: { select: { items: true } } },
    });
    return Response.json({ subcategories });
  });
}

export async function POST(request: Request) {
  return handleRoute(async () => {
    const parsed = subcategoryCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "SUBCATEGORY_REQUIRED");
    const { nameEn, ...rest } = parsed.data;
    const subcategory = await prisma.subcategory.create({
      data: { ...rest, nameEn: nameEn || null },
    });
    return Response.json({ subcategory }, { status: 201 });
  });
}
