import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { categorySchema, itemCreateSchema } from "@/lib/validation";
import { baseUnitsFor, purchaseUnitsFor } from "@/lib/units";
import type { Unit } from "@prisma/client";

export async function GET(request: Request) {
  return handleRoute(async () => {
    const params = new URL(request.url).searchParams;
    const category = categorySchema.safeParse(params.get("category")).success
      ? (params.get("category") as "FLOWER" | "SUPPLY")
      : undefined;
    const subcategoryId = params.get("subcategoryId");
    const q = params.get("q")?.trim();
    const includeInactive = params.get("includeInactive") === "1";

    const items = await prisma.item.findMany({
      where: {
        ...(category ? { category } : {}),
        ...(subcategoryId ? { subcategoryId: Number(subcategoryId) } : {}),
        ...(includeInactive ? {} : { isActive: true }),
        ...(q
          ? {
              OR: [
                { nameZh: { contains: q } },
                { nameEn: { contains: q, mode: "insensitive" as const } },
                { aliases: { some: { aliasLower: { contains: q.toLowerCase() } } } },
              ],
            }
          : {}),
      },
      include: { subcategory: true, aliases: { orderBy: { id: "asc" } } },
      orderBy: [{ category: "asc" }, { nameZh: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    });
    return Response.json({ items });
  });
}

export async function POST(request: Request) {
  return handleRoute(async () => {
    const parsed = itemCreateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const data = await validateItemPayload(parsed.data);

    const aliases = normalizeAliases(parsed.data.aliases ?? []);
    await assertAliasesFree(aliases);

    const item = await prisma.item.create({
      data: {
        ...data,
        aliases: {
          create: aliases.map((a) => ({ alias: a, aliasLower: a.toLowerCase() })),
        },
      },
      include: { subcategory: true, aliases: true },
    });
    return Response.json({ item }, { status: 201 });
  });
}

// ---------- shared semantic validation ----------

type ItemPayload = {
  nameZh?: string | null;
  nameEn?: string | null;
  category: "FLOWER" | "SUPPLY";
  baseUnit: string;
  subcategoryId?: number | null;
  defaultPurchaseUnit?: string | null;
  defaultConversionFactor?: number | null;
  notes?: string | null;
};

export type ValidatedItemData = {
  nameZh: string | null;
  nameEn: string | null;
  category: "FLOWER" | "SUPPLY";
  baseUnit: Unit;
  subcategoryId: number | null;
  defaultPurchaseUnit: Unit | null;
  defaultConversionFactor: number | null;
  notes: string | null;
};

export async function validateItemPayload(data: ItemPayload): Promise<ValidatedItemData> {
  if (!data.nameZh && !data.nameEn) throw new ApiError(400, "ITEM_NAME_REQUIRED");

  // Flowers are always consumed by stem; supplies use their own base unit.
  const allowedBase: readonly Unit[] = baseUnitsFor(data.category);
  if (!allowedBase.includes(data.baseUnit as Unit)) {
    throw new ApiError(400, "BASE_UNIT_INVALID");
  }
  const baseUnit = data.baseUnit as Unit;

  // The default purchase unit must make sense for the category.
  let defaultPurchaseUnit: Unit | null = null;
  let defaultConversionFactor: number | null = null;
  if (data.defaultPurchaseUnit) {
    const allowedPurchase: readonly Unit[] = purchaseUnitsFor(data.category);
    if (!allowedPurchase.includes(data.defaultPurchaseUnit as Unit)) {
      throw new ApiError(400, "BASE_UNIT_INVALID");
    }
    defaultPurchaseUnit = data.defaultPurchaseUnit as Unit;
    if (data.defaultPurchaseUnit === baseUnit) {
      defaultConversionFactor = 1; // same unit — no conversion needed
    } else if (data.defaultConversionFactor != null) {
      if (!(data.defaultConversionFactor > 0)) throw new ApiError(400, "FACTOR_INVALID");
      defaultConversionFactor = data.defaultConversionFactor;
    }
  }

  if (data.subcategoryId != null) {
    const sub = await prisma.subcategory.findUnique({
      where: { id: data.subcategoryId },
    });
    if (!sub) throw new ApiError(400, "VALIDATION");
  }

  return {
    nameZh: data.nameZh || null,
    nameEn: data.nameEn || null,
    category: data.category,
    baseUnit,
    subcategoryId: data.subcategoryId ?? null,
    defaultPurchaseUnit,
    defaultConversionFactor,
    notes: data.notes || null,
  };
}

export function normalizeAliases(aliases: string[]): string[] {
  const cleaned = aliases.map((a) => a.trim()).filter((a) => a.length > 0);
  if (cleaned.length !== aliases.length) throw new ApiError(400, "ALIAS_REQUIRED");
  return [...new Set(cleaned)];
}

export async function assertAliasesFree(aliases: string[], excludeItemId?: number) {
  for (const a of aliases) {
    const taken = await prisma.itemAlias.findUnique({ where: { aliasLower: a.toLowerCase() } });
    if (taken && taken.itemId !== excludeItemId) {
      throw new ApiError(409, "ALIAS_TAKEN", { alias: taken.alias });
    }
  }
}
