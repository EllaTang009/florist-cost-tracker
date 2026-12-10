import { prisma } from "@/lib/prisma";
import { BASE_CURRENCY, CURRENCIES } from "@/lib/currency";
import { FLOWER_PURCHASE_UNITS, SUPPLY_PURCHASE_UNITS } from "@/lib/units";

// Prompt builder — pure over plain catalog rows so it is unit-testable and
// shared by the openai-compatible provider.
export type PromptItem = {
  id: number;
  nameZh: string | null;
  nameEn: string | null;
  category: string;
  baseUnit: string;
  aliases: { alias: string }[];
};

export type PromptSupplier = { id: number; name: string; nameEn: string | null };

export async function buildPrompt(): Promise<{
  system: string;
  user: string;
}> {
  const [items, suppliers] = await Promise.all([
    prisma.item.findMany({
      where: { isActive: true },
      select: {
        id: true,
        nameZh: true,
        nameEn: true,
        category: true,
        baseUnit: true,
        aliases: { select: { alias: true } },
      },
      orderBy: { id: "asc" },
    }),
    prisma.supplier.findMany({
      where: { isActive: true },
      select: { id: true, name: true, nameEn: true },
      orderBy: { id: "asc" },
    }),
  ]);

  const system =
    "You are a bookkeeping assistant for a flower shop. You read receipts " +
    "(paper receipt photos from flower markets, or online order screenshots) " +
    "and return STRICT JSON only — no prose, no markdown fences. " +
    "NEVER invent values: any field you cannot read with confidence is null. " +
    "NEVER guess how many stems/blocks/sheets are in a bunch, box or pack " +
    "(no conversion factors, no per-stem prices) — the owner enters those. " +
    "Each line's confidence (0..1) should reflect its LEAST certain field " +
    "(handwriting, blur, inferred values lower it); the review screen uses " +
    "it to flag lines for double-checking.";

  const year = new Date().getFullYear();

  const catalog = [
    `Known suppliers (id | name | english name):`,
    ...suppliers.map((s) => `- ${s.id} | ${s.name} | ${s.nameEn ?? "-"}`),
    `Known items (id | chinese | english | category | base unit | aliases):`,
    ...items.map((i) =>
      `- ${i.id} | ${i.nameZh ?? "-"} | ${i.nameEn ?? "-"} | ${i.category} | ${i.baseUnit} | ${i.aliases
        .map((a) => a.alias)
        .join(", ") || "-"}`
    ),
  ].join("\n");

  const user =
    `Extract this receipt into JSON with EXACTLY this shape:\n` +
    `{"supplierRawName": string|null, "invoiceNumber": string|null, ` +
    `"orderDate": "YYYY-MM-DD"|null, ` +
    `"currency": "USD"|"CNY"|string|null, "lines": [{"rawItemName": string, ` +
    `"attribute": string|null, "rawUnit": string|null, "quantity": number|null, ` +
    `"listPrice": number|null, "unitPrice": number|null, ` +
    `"lineTotal": number|null, "confidence": number}], "shippingFee": number|null, ` +
    `"otherFee": number|null, "receiptTotal": number|null, ` +
    `"totalSaved": number|null, "feesNote": string|null, "note": string|null}\n` +
    `Rules:\n` +
    `- supplierRawName: the large title/header at the top of the receipt ` +
    `(market or stall name, shop name, or online store name) — verbatim.\n` +
    `- invoiceNumber: the supplier's invoice/receipt/order number if printed ` +
    `(e.g. "Invoice #517046", Taobao order id) — just the number/text, no label.\n` +
    `- orderDate: normalize to YYYY-MM-DD. Handle formats like 10/29/26, ` +
    `12/9, 12/09/2026, 2026-12-09, 2026年12月9日, 12月9日 — month/day order ` +
    `follows the receipt's locale (10/29/26 on a US invoice is October 29). ` +
    `If the year is missing, assume ${year}.\n` +
    `- One entry per receipt line. rawItemName EXACTLY as written ` +
    `(Chinese, English, product+variety names, possibly handwritten — do ` +
    `not translate, expand or clean them).\n` +
    `- attribute: variant text that is NOT a unit — stem length (50CM), ` +
    `grade, or color (WHITE). Wholesale flower invoices often have a ` +
    `separate Attribute/Variety column; copy it verbatim. Never put an ` +
    `attribute into rawUnit.\n` +
    `- rawUnit: the unit the goods are SOLD IN (bunch/扎/箱/pack…), null ` +
    `when the receipt has no unit column. NEVER a length or color — "50CM" ` +
    `and "WHITE" are attributes, not units.\n` +
    `- quantity as written (Qty); lineTotal = the amount actually charged ` +
    `for the line ("Amount"/"Your Price" total); unitPrice = per-unit ` +
    `actually-paid price (net, after discount); listPrice = the printed ` +
    `list price BEFORE discount (null when absent). Copy digits exactly; ` +
    `use null for anything unreadable.\n` +
    `- Do NOT invent conversion factors (stems per bunch, sheets per pack, ` +
    `meters per roll) and do NOT derive per-stem prices. The raw receipt ` +
    `numbers are all you report.\n` +
    `- shippingFee/otherFee: order-level extra costs printed on the receipt ` +
    `(delivery/运费/邮费 etc.), null if absent. receiptTotal: the grand ` +
    `total printed on the receipt, null if not shown. totalSaved: the ` +
    `amount the receipt says was saved vs list prices ("You Saved 22.30"), ` +
    `null if not shown.\n` +
    `- Valid purchase units are ${[...FLOWER_PURCHASE_UNITS, ...SUPPLY_PURCHASE_UNITS].join("/")} ` +
    `(flowers: ${FLOWER_PURCHASE_UNITS.join("/")}; supplies: ${SUPPLY_PURCHASE_UNITS.join("/")}); ` +
    `receipt words like 扎/束/bunch mean BUNCH — still copy them verbatim into rawUnit.\n` +
    `- Supported currencies: ${CURRENCIES.join("/")}. Base currency: ${BASE_CURRENCY}.\n` +
    `- Known catalog for context (do NOT translate or normalize raw names; ` +
    `do NOT force-match — an unknown item is fine):\n${catalog}\n` +
    `Return JSON only.`;

  return { system, user };
}
