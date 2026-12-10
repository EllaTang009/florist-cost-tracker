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

// Scan flow: an unmatched receipt line can carry a NEW item draft, created
// in the same transaction when the owner confirms the review.
export const newItemInputSchema = z.object({
  nameZh: z.string().trim().min(1),
  nameEn: z.string().trim().nullable().optional(),
  category: categorySchema,
  baseUnit: unitSchema,
  // receipt name stored as an alias so future receipts auto-match
  alias: z.string().trim().nullable().optional(),
});

export const newSupplierInputSchema = z.object({
  name: z.string().trim().min(1),
  type: supplierTypeSchema.default("FLOWER_MARKET"),
  platform: z.string().trim().nullable().optional(),
});

export const purchaseLineInputSchema = z
  .object({
    itemId: z.coerce.number().int().positive().nullable().optional(),
    newItem: newItemInputSchema.nullable().optional(),
    rawItemName: z.string().trim().nullable().optional(),
    rawUnit: z.string().trim().nullable().optional(),
    // variant text that is NOT a unit (length/grade/color, e.g. "50CM")
    attribute: z.string().trim().nullable().optional(),
    quantity: z.coerce.number().positive(),
    purchaseUnit: unitSchema,
    conversionFactor: z.coerce.number().positive().nullable().optional(),
    unitPrice: z.coerce.number().positive().nullable().optional(),
    // per-unit list price before discount — display-only
    listPrice: z.coerce.number().positive().nullable().optional(),
    lineTotal: z.coerce.number().positive().nullable().optional(),
  })
  .refine((l) => l.itemId != null || l.newItem != null, {
    message: "itemId or newItem required",
  });

export const purchaseOrderInputSchema = z
  .object({
    supplierId: z.coerce.number().int().positive().nullable().optional(),
    newSupplier: newSupplierInputSchema.nullable().optional(),
    // supplier's invoice/receipt number, for duplicate detection
    invoiceNumber: z.string().trim().max(64).nullable().optional(),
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
  })
  .refine((o) => o.supplierId != null || o.newSupplier != null, {
    message: "supplierId or newSupplier required",
  });
