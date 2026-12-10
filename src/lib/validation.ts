import { z } from "zod";
import { factorMustBeInteger } from "./units.ts";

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

// Suppliers get a primary (Chinese) name plus an optional English name.
// The primary name is nullable: receipts from US wholesalers only carry an
// English name. At least ONE of the two is required.
const supplierCreateBase = z.object({
  name: z.string().trim().nullable().optional(),
  nameEn: z.string().trim().nullable().optional(),
  type: supplierTypeSchema,
  platform: z.string().trim().nullable().optional(),
  defaultCurrency: currencySchema.nullable().optional(),
  phone: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});

export const supplierCreateSchema = supplierCreateBase.refine(
  (s) => (s.name && s.name.trim()) || (s.nameEn && s.nameEn.trim()),
  { message: "name or nameEn required" }
);

export const supplierUpdateSchema = supplierCreateBase.partial().extend({
  isActive: z.boolean().optional(),
});

export const subcategoryCreateSchema = z.object({
  nameZh: z.string().trim().min(1),
  nameEn: z.string().trim().nullable().optional(),
  category: categorySchema.default("SUPPLY"),
});

// Chinese names are optional: an item needs at least ONE name (Chinese OR
// English) — receipts often only have the English name, and the owner can
// fill the translation in later.
const itemCreateBase = z.object({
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

export const itemCreateSchema = itemCreateBase
  .refine((i) => (i.nameZh && i.nameZh.trim()) || (i.nameEn && i.nameEn.trim()), {
    message: "nameZh or nameEn required",
  })
  // a countable base unit (STEM/SHEET/PIECE/BLOCK) can't hold 12.5 things
  .refine(
    (i) =>
      !(
        i.defaultConversionFactor != null &&
        factorMustBeInteger(i.baseUnit) &&
        !Number.isInteger(i.defaultConversionFactor)
      ),
    { message: "default factor must be a whole number" }
  );

export const itemUpdateSchema = itemCreateBase.partial().extend({
  isActive: z.boolean().optional(),
});

export const aliasCreateSchema = z.object({
  alias: z.string().trim().min(1),
});

// ---------- purchase orders ----------

// Scan flow: an unmatched receipt line can carry a NEW item draft, created
// in the same transaction when the owner confirms the review. One name is
// enough (Chinese OR English).
export const newItemInputSchema = z
  .object({
    nameZh: z.string().trim().nullable().optional(),
    nameEn: z.string().trim().nullable().optional(),
    category: categorySchema,
    baseUnit: unitSchema,
    // receipt name stored as an alias so future receipts auto-match
    alias: z.string().trim().nullable().optional(),
  })
  .refine((i) => (i.nameZh && i.nameZh.trim()) || (i.nameEn && i.nameEn.trim()), {
    message: "nameZh or nameEn required",
  });

// Scan flow new-supplier draft: CJK names land in `name`, ASCII receipt
// names (UNITED WHOLESALE FLOWERS) in `nameEn` — one of them is required.
export const newSupplierInputSchema = z
  .object({
    name: z.string().trim().nullable().optional(),
    nameEn: z.string().trim().nullable().optional(),
    type: supplierTypeSchema.default("FLOWER_MARKET"),
    platform: z.string().trim().nullable().optional(),
  })
  .refine((s) => (s.name && s.name.trim()) || (s.nameEn && s.nameEn.trim()), {
    message: "name or nameEn required",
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
    // where the rate came from: auto = official month-start rate (with its
    // publication date), manual = owner override, seed = demo data.
    // Omitted on edit = keep what the order already has.
    rateSource: z.enum(["auto", "manual", "seed"]).nullable().optional(),
    rateDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD")
      .nullable()
      .optional(),
    deliveryFee: z.coerce.number().nonnegative().default(0),
    otherFee: z.coerce.number().nonnegative().default(0),
    feesNote: z.string().trim().nullable().optional(),
    note: z.string().trim().nullable().optional(),
    lines: z.array(purchaseLineInputSchema).min(1),
  })
  .refine((o) => o.supplierId != null || o.newSupplier != null, {
    message: "supplierId or newSupplier required",
  })
  // Whole-number factors for countable base units: a bunch holds 10/20/25
  // stems, never 12.5. Lines referencing EXISTING items are checked in the
  // service layer (their base unit lives in the database, not the payload).
  .superRefine((o, ctx) => {
    for (const [i, line] of o.lines.entries()) {
      const factor = line.conversionFactor;
      if (factor == null || !line.newItem) continue;
      if (factorMustBeInteger(line.newItem.baseUnit) && !Number.isInteger(factor)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lines", i, "conversionFactor"],
          message: "factor must be a whole number",
        });
      }
    }
  });
