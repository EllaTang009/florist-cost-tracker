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
    "Copy names and unit words EXACTLY as written on the receipt into " +
    "rawItemName/rawUnit. Do NOT guess conversion factors. " +
    "currency must be a 3-letter ISO code. orderDate must be YYYY-MM-DD. " +
    "confidence per line is 0..1 and should be honest: use low values when " +
    "the photo is blurry, handwritten, or a field was inferred.";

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
    `{"supplierRawName": string|null, "orderDate": "YYYY-MM-DD"|null, ` +
    `"currency": "USD"|"CNY"|string|null, "lines": [{"rawItemName": string, ` +
    `"rawUnit": string|null, "quantity": number|null, "unitPrice": number|null, ` +
    `"lineTotal": number|null, "confidence": number}], "shippingFee": number|null, ` +
    `"otherFee": number|null, "feesNote": string|null, "note": string|null}\n` +
    `Rules:\n` +
    `- One entry per receipt line; rawItemName/rawUnit verbatim from the receipt.\n` +
    `- For each line give EITHER unitPrice (per rawUnit) OR lineTotal, whichever is printed; both if both are printed.\n` +
    `- shippingFee/otherFee are order-level extra costs printed on the receipt (delivery/运费 etc.), 0-free = null if absent.\n` +
    `- Valid purchase units are ${[...FLOWER_PURCHASE_UNITS, ...SUPPLY_PURCHASE_UNITS].join("/")} ` +
    `(flowers: ${FLOWER_PURCHASE_UNITS.join("/")}; supplies: ${SUPPLY_PURCHASE_UNITS.join("/")}); ` +
    `receipt words like 扎/束/bunch mean BUNCH — still copy them verbatim into rawUnit.\n` +
    `- Supported currencies: ${CURRENCIES.join("/")}. Base currency: ${BASE_CURRENCY}.\n` +
    `- Known catalog for matching (do NOT translate or normalize raw names):\n${catalog}\n` +
    `Return JSON only.`;

  return { system, user };
}
