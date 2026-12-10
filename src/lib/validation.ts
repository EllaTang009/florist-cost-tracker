import { z } from "zod";

export const unitSchema = z.enum([
  "STEM",
  "BUNCH",
  "BOX",
  "PACK",
  "SHEET",
  "ROLL",
  "METER",
  "BLOCK",
  "PIECE",
]);

export const categorySchema = z.enum(["FLOWER", "SUPPLY"]);

export const currencySchema = z.enum(["USD", "CNY"]);

export const supplierTypeSchema = z.enum([
  "FLOWER_MARKET",
  "SUPPLY_VENDOR",
  "ONLINE_STORE",
]);

export const supplierCreateSchema = z.object({
  name: z.string().trim().min(1),
  nameEn: z.string().trim().nullable().optional(),
  type: supplierTypeSchema,
  platform: z.string().trim().nullable().optional(),
  defaultCurrency: currencySchema.nullable().optional(),
  phone: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});

export const supplierUpdateSchema = supplierCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const subcategoryCreateSchema = z.object({
  nameZh: z.string().trim().min(1),
  nameEn: z.string().trim().nullable().optional(),
  category: categorySchema.default("SUPPLY"),
});

export const itemCreateSchema = z.object({
  nameZh: z.string().trim().nullable().optional(),
  nameEn: z.string().trim().nullable().optional(),
  category: categorySchema,
  baseUnit: unitSchema,
  subcategoryId: z.coerce.number().int().positive().nullable().optional(),
  defaultPurchaseUnit: unitSchema.nullable().optional(),
  defaultConversionFactor: z.coerce.number().positive().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
  aliases: z.array(z.string()).optional(),
});

export const itemUpdateSchema = itemCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const aliasCreateSchema = z.object({
  alias: z.string().trim().min(1),
});

// ---------- purchase orders ----------

export const purchaseLineInputSchema = z.object({
  itemId: z.coerce.number().int().positive(),
  rawItemName: z.string().trim().nullable().optional(),
  rawUnit: z.string().trim().nullable().optional(),
  quantity: z.coerce.number().positive(),
  purchaseUnit: unitSchema,
  conversionFactor: z.coerce.number().positive().nullable().optional(),
  unitPrice: z.coerce.number().positive().nullable().optional(),
  lineTotal: z.coerce.number().positive().nullable().optional(),
});

export const purchaseOrderInputSchema = z.object({
  supplierId: z.coerce.number().int().positive(),
  // date-only string; stored as UTC-noon @db.Date
  orderDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD"),
  source: z.enum(["MANUAL", "IMPORT", "AI"]).default("MANUAL"),
  currency: currencySchema,
  exchangeRateToBase: z.coerce.number().positive(),
  deliveryFee: z.coerce.number().nonnegative().default(0),
  otherFee: z.coerce.number().nonnegative().default(0),
  feesNote: z.string().trim().nullable().optional(),
  note: z.string().trim().nullable().optional(),
  lines: z.array(purchaseLineInputSchema).min(1),
});
