// Pure scan-draft mapping: AI extraction JSON → editable review draft, and
// the all-lines totals used for the receipt-total cross-check.
// No react/next-intl imports — also exercised directly by node --test.
import Decimal from "decimal.js";
// explicit .ts extensions — this module is also exercised by node --test,
// which cannot resolve the "@/" alias or extensionless relative imports
import { isCurrency } from "./currency.ts";
import { hasZhText } from "./format.ts";
import { FLOWER_PURCHASE_UNITS, SUPPLY_PURCHASE_UNITS } from "./units.ts";
import { receiptTotalMismatch } from "./purchase-math.ts";
import { normalizeUnit, matchSupplier, matchItem, isFlowerName } from "./matching.ts";
import type { ItemDTO } from "./types.ts";
import type { Unit } from "@prisma/client";

export type DraftLine = {
  key: number;
  rawItemName: string;
  // Variant text that is NOT a unit — length/grade/color ("50CM", "WHITE").
  attribute: string;
  rawUnit: string | null;
  unit: string; // normalized canonical unit ("" = unknown)
  quantity: string;
  unitPrice: string; // actually paid (net)
  listPrice: string; // printed price before discount (display-only)
  lineTotal: string;
  confidence: number | null;
  itemId: number | null;
  factor: string;
  rememberAlias: boolean;
  aliasSaved: boolean;
  // new-item draft (unmatched lines) — created on confirm, in the same
  // transaction as the order
  newNameZh: string;
  newNameEn: string;
  newCategory: "FLOWER" | "SUPPLY";
  newBaseUnit: string;
};

export type DraftNewSupplier = {
  // CJK names land in the primary (Chinese) field, ASCII receipt names
  // ("UNITED WHOLESALE FLOWERS") in nameEn — exactly one is pre-filled.
  name: string;
  nameEn: string;
  type: "FLOWER_MARKET" | "ONLINE_STORE";
  platform: string;
};

export type Draft = {
  fileIds: number[];
  images: { id: number; url: string }[];
  supplierRawName: string | null;
  supplierId: number | null;
  // new-supplier draft (no catalog match) — created on confirm
  newSupplier: DraftNewSupplier | null;
  invoiceNumber: string;
  orderDate: string;
  currency: string;
  rate: string;
  // rate provenance, filled by the review screen's month-start prefill:
  // rateManual = the owner typed their own rate (never auto-clobbered),
  // rateDate = publication date of the auto rate, rateWarning = offline /
  // unavailable notice from the rate service.
  rateManual: boolean;
  rateDate: string | null;
  rateWarning: string | null;
  deliveryFee: string;
  otherFee: string;
  receiptTotal: string | null;
  totalSaved: string | null;
  feesNote: string | null;
  note: string | null;
  // raw provider JSON, kept for the "show raw AI result" debug panel
  raw: unknown;
  lines: DraftLine[];
};

export type ExtractionInput = {
  supplierRawName?: string | null;
  invoiceNumber?: string | null;
  orderDate?: string | null;
  currency?: string | null;
  lines: {
    rawItemName: string;
    attribute?: string | null;
    rawUnit?: string | null;
    quantity?: number | null;
    listPrice?: number | null;
    unitPrice?: number | null;
    lineTotal?: number | null;
    confidence?: number | null;
  }[];
  shippingFee?: number | null;
  otherFee?: number | null;
  receiptTotal?: number | null;
  totalSaved?: number | null;
  feesNote?: string | null;
  note?: string | null;
};

type SupplierLike = {
  id: number;
  name: string | null;
  nameEn?: string | null;
  type: string;
};

// Title-cases an ASCII receipt name for the new-item draft
// ("ROSE PNK (PINK)" → "Rose Pnk (Pink)").
function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/(^|[\s(\-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
}

// Builds the in-memory draft from an extraction: matches supplier + items
// (exact name/alias only), normalizes units, keeps raw text, pre-fills the
// factor from the item default. Unmatched lines pre-fill a NEW ITEM draft —
// flowers default to FLOWER/STEM with purchase unit BUNCH (so a unit-less
// wholesale invoice flags "missing factor" instead of booking supplies) —
// and an unmatched supplier pre-fills a NEW SUPPLIER draft. Attribute text
// ("50CM", "WHITE") is never treated as a unit.
export function draftFromExtraction(
  extraction: ExtractionInput,
  images: { id: number; url: string }[],
  suppliers: SupplierLike[],
  items: ItemDTO[],
  baseCurrency: string,
  today: string,
  nextKey: () => number
): Draft {
  const supplierId = extraction.supplierRawName
    ? matchSupplier(extraction.supplierRawName, suppliers)
    : null;
  const matchedSupplier = suppliers.find((s) => s.id === supplierId) ?? null;
  // An unmatched supplier drafts as a flower market — wholesale receipts
  // (the common scan case) then default to flowers.
  const supplierIsFlowerMarket =
    (matchedSupplier?.type ?? "FLOWER_MARKET") === "FLOWER_MARKET";

  return {
    fileIds: images.map((i) => i.id),
    images,
    supplierRawName: extraction.supplierRawName ?? null,
    supplierId,
    newSupplier:
      supplierId == null && extraction.supplierRawName
        ? {
            // no CJK characters → English field, Chinese stays empty
            name: hasZhText(extraction.supplierRawName) ? extraction.supplierRawName.trim() : "",
            nameEn: hasZhText(extraction.supplierRawName) ? "" : extraction.supplierRawName.trim(),
            type: "FLOWER_MARKET",
            platform: "",
          }
        : null,
    invoiceNumber: extraction.invoiceNumber ?? "",
    orderDate: extraction.orderDate ?? today,
    currency:
      extraction.currency && isCurrency(extraction.currency)
        ? extraction.currency
        : baseCurrency,
    rate: "1",
    rateManual: false,
    rateDate: null,
    rateWarning: null,
    deliveryFee: extraction.shippingFee ? String(extraction.shippingFee) : "",
    otherFee: extraction.otherFee ? String(extraction.otherFee) : "",
    receiptTotal:
      extraction.receiptTotal != null ? String(extraction.receiptTotal) : null,
    totalSaved:
      extraction.totalSaved != null ? String(extraction.totalSaved) : null,
    feesNote: extraction.feesNote ?? null,
    note: extraction.note ?? null,
    raw: extraction,
    lines: extraction.lines.map((l) => {
      const itemId = matchItem(l.rawItemName, items);
      const item = items.find((i) => i.id === itemId) ?? null;

      // attribute vs unit: a unit word must normalize to a real purchase
      // unit — anything else (contains digits, colors, lengths) is variant
      // text and lands in the attribute field, never the unit.
      let attribute = (l.attribute ?? "").trim();
      const norm = l.rawUnit ? normalizeUnit(l.rawUnit) : null;
      const rawUnitText = (l.rawUnit ?? "").trim();
      if (rawUnitText && !norm && rawUnitText !== attribute) {
        // the AI put variant text into rawUnit — demote it
        attribute = attribute ? `${attribute} ${rawUnitText}` : rawUnitText;
      }

      const nameForGuess = `${l.rawItemName} ${attribute}`;
      const flowerDefault =
        supplierIsFlowerMarket ||
        isFlowerName(nameForGuess) ||
        (norm != null && (FLOWER_PURCHASE_UNITS as string[]).includes(norm));
      const newCategory: "FLOWER" | "SUPPLY" = flowerDefault ? "FLOWER" : "SUPPLY";
      const newBaseUnit: Unit = flowerDefault
        ? "STEM"
        : norm != null && (SUPPLY_PURCHASE_UNITS as string[]).includes(norm)
          ? norm
          : "PIECE";

      // unit: normalized raw unit beats item defaults; a unit-less flower
      // line defaults to BUNCH (factor then flagged as missing).
      const unit =
        norm ??
        item?.defaultPurchaseUnit ??
        item?.baseUnit ??
        (newCategory === "FLOWER" ? "BUNCH" : "");

      // new-item name prefill includes the attribute ("Rose Pink 50cm").
      // Placement follows the same language rule as suppliers: a name with
      // CJK characters goes to the Chinese field, anything else (pure or
      // mixed ASCII, "50CM", "WHITE") to the English field.
      const attrLower = attribute.toLowerCase();
      const alreadyInName = attrLower !== "" && l.rawItemName.toLowerCase().includes(attrLower);
      const attrSuffix = attribute && !alreadyInName ? ` ${attrLower}` : "";
      const nameHasCJK = hasZhText(l.rawItemName);

      return {
        key: nextKey(),
        rawItemName: l.rawItemName,
        attribute,
        rawUnit: rawUnitText || null,
        unit,
        quantity: l.quantity != null ? String(l.quantity) : "",
        unitPrice: l.unitPrice != null ? String(l.unitPrice) : "",
        listPrice: l.listPrice != null ? String(l.listPrice) : "",
        lineTotal: l.lineTotal != null ? String(l.lineTotal) : "",
        confidence: l.confidence ?? null,
        itemId,
        factor: item?.defaultConversionFactor
          ? String(Number(item.defaultConversionFactor))
          : "",
        rememberAlias: false,
        aliasSaved: false,
        newNameZh: nameHasCJK ? `${l.rawItemName}${attrSuffix}` : "",
        newNameEn: nameHasCJK ? "" : `${titleCase(l.rawItemName)}${attrSuffix}`,
        newCategory,
        newBaseUnit,
      };
    }),
  };
}

// All-lines totals for the receipt cross-check: every line counts (net =
// lineTotal, or unitPrice × quantity when only the unit price is printed),
// including rows that are still flagged — so the computed number can be
// compared against the printed receipt total even while rows are incomplete.
export function draftCheckSummary(draft: Draft): {
  netSubtotal: Decimal;
  listSubtotal: Decimal | null;
  grandNet: Decimal;
  mismatch: boolean | null;
} {
  let netSubtotal = new Decimal(0);
  let listSubtotal = new Decimal(0);
  let hasList = false;
  for (const l of draft.lines) {
    const qty = new Decimal(l.quantity || 0);
    const net = l.lineTotal
      ? new Decimal(l.lineTotal)
      : l.unitPrice
        ? qty.times(l.unitPrice)
        : new Decimal(0);
    netSubtotal = netSubtotal.plus(net);
    if (l.listPrice) {
      hasList = true;
      listSubtotal = listSubtotal.plus(qty.times(l.listPrice));
    }
  }
  const delivery = new Decimal(draft.deliveryFee || 0);
  const other = new Decimal(draft.otherFee || 0);
  const grandNet = netSubtotal.plus(delivery).plus(other);
  return {
    netSubtotal,
    listSubtotal: hasList ? listSubtotal : null,
    grandNet,
    mismatch: receiptTotalMismatch(draft.receiptTotal, grandNet),
  };
}
