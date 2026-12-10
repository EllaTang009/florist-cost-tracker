export type SupplierDTO = {
  id: number;
  name: string;
  nameEn: string | null;
  type: "FLOWER_MARKET" | "SUPPLY_VENDOR";
  phone: string | null;
  notes: string | null;
  isActive: boolean;
};

export type SubcategoryLite = {
  id: number;
  nameZh: string | null;
  nameEn: string | null;
  category: "FLOWER" | "SUPPLY";
};

export type SubcategoryDTO = SubcategoryLite & {
  _count: { items: number };
};

export type ItemAliasDTO = {
  id: number;
  itemId: number;
  alias: string;
  aliasLower: string;
};

export type ItemDTO = {
  id: number;
  nameZh: string | null;
  nameEn: string | null;
  category: "FLOWER" | "SUPPLY";
  baseUnit: string;
  subcategoryId: number | null;
  defaultPurchaseUnit: string | null;
  defaultConversionFactor: string | null; // Prisma Decimal → string in JSON
  notes: string | null;
  isActive: boolean;
  subcategory: SubcategoryLite | null;
  aliases: ItemAliasDTO[];
};
