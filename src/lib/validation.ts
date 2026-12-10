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

export const supplierTypeSchema = z.enum(["FLOWER_MARKET", "SUPPLY_VENDOR"]);

export const supplierCreateSchema = z.object({
  name: z.string().trim().min(1),
  nameEn: z.string().trim().nullable().optional(),
  type: supplierTypeSchema,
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
