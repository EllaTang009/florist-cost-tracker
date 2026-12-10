import { z } from "zod";

// Shape every provider must return (mock and openai-compatible alike).
// Amounts/quantities are numbers-or-null; the review screen fills what is
// missing and the server recomputes everything on confirm.
export const extractedLineSchema = z.object({
  rawItemName: z.string().trim().min(1),
  rawUnit: z.string().trim().nullable().optional(),
  quantity: z.coerce.number().positive().nullable().optional(),
  unitPrice: z.coerce.number().positive().nullable().optional(),
  lineTotal: z.coerce.number().positive().nullable().optional(),
  // 0..1 — how sure the provider is about this line; low values surface a
  // "double-check" badge on the review screen.
  confidence: z.coerce.number().min(0).max(1).nullable().optional(),
});

export const extractedReceiptSchema = z.object({
  supplierRawName: z.string().trim().nullable().optional(),
  // YYYY-MM-DD (the prompt asks for it; null → review screen defaults today)
  orderDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  currency: z.string().trim().nullable().optional(),
  lines: z.array(extractedLineSchema).min(1),
  shippingFee: z.coerce.number().nonnegative().nullable().optional(),
  otherFee: z.coerce.number().nonnegative().nullable().optional(),
  // The grand total printed on the receipt (if any) — cross-checked against
  // lines + fees on the review screen.
  receiptTotal: z.coerce.number().nonnegative().nullable().optional(),
  feesNote: z.string().trim().nullable().optional(),
  note: z.string().trim().nullable().optional(),
});

export type ExtractedLine = z.infer<typeof extractedLineSchema>;
export type ExtractedReceipt = z.infer<typeof extractedReceiptSchema>;

// ---------- mock provider ----------
// Kept in this self-contained file (only zod as import) so node --test can
// exercise it together with the schema.

export const MOCK_SCENARIOS: { id: string; labelZh: string; labelEn: string }[] = [
  { id: "market-usd", labelZh: "洛杉矶花市 · 纸质小票（美元）", labelEn: "LA flower market paper receipt (USD)" },
  { id: "taobao-cny", labelZh: "淘宝订单截图（人民币）", labelEn: "Taobao order screenshot (CNY)" },
];

type ScenarioLine = {
  rawItemName: string;
  rawUnit: string;
  quantity: number;
  unitPrice?: number;
  lineTotal?: number;
  confidence: number;
};

type Scenario = {
  supplierRawName: string;
  orderDate: string;
  currency: string;
  lines: ScenarioLine[];
  shippingFee?: number;
  receiptTotal?: number;
  feesNote?: string;
  note?: string;
};

// Realistic, deliberately imperfect receipts: one line matches through an
// EXACT alias, one item the shop has never bought (unmatched → new-item
// draft), a boxed flower line with no remembered factor, and one line with
// low AI confidence. The Taobao total is deliberately off by 0.2 so the
// review screen's cross-check warning can be demonstrated.
const SCENARIOS: Record<string, Scenario> = {
  "market-usd": {
    supplierRawName: "Los Angeles Flower Market — Stall 12",
    orderDate: "2026-12-08",
    currency: "USD",
    lines: [
      { rawItemName: "卡罗拉", rawUnit: "扎", quantity: 5, unitPrice: 32, confidence: 0.95 },
      { rawItemName: "尤加利", rawUnit: "箱", quantity: 1, unitPrice: 85, confidence: 0.9 },
      { rawItemName: "绣球", rawUnit: "束", quantity: 4, unitPrice: 18, confidence: 0.86 },
      { rawItemName: "Sunflower", rawUnit: "BUNCH", quantity: 6, unitPrice: 12, confidence: 0.55 },
    ],
    shippingFee: 12,
    receiptTotal: 361,
    feesNote: "Cash — includes $12 refrigerated delivery",
  },
  "taobao-cny": {
    supplierRawName: "花语包装旗舰店",
    orderDate: "2026-12-05",
    currency: "CNY",
    lines: [
      { rawItemName: "韩式包装纸", rawUnit: "包", quantity: 4, lineTotal: 88, confidence: 0.92 },
      { rawItemName: "丝带", rawUnit: "卷", quantity: 5, unitPrice: 18, confidence: 0.88 },
      { rawItemName: "太空棉收纳袋", rawUnit: "个", quantity: 2, unitPrice: 25.9, confidence: 0.6 },
    ],
    shippingFee: 8,
    receiptTotal: 238,
    feesNote: "海运费 sea freight",
    note: "Sea freight, arrives in ~20 days",
  },
};

export class MockReceiptExtractor {
  readonly name = "mock" as const;

  async extract(req: { scenario?: string }): Promise<ExtractedReceipt> {
    const scenario = SCENARIOS[req.scenario ?? "market-usd"] ?? SCENARIOS["market-usd"];
    // Shape identical to what a real provider returns — validated by the
    // same zod schema so the rest of the flow cannot tell them apart.
    const payload = {
      supplierRawName: scenario.supplierRawName,
      orderDate: scenario.orderDate,
      currency: scenario.currency,
      lines: scenario.lines.map((l) => ({
        rawItemName: l.rawItemName,
        rawUnit: l.rawUnit,
        quantity: l.quantity,
        unitPrice: l.unitPrice ?? null,
        lineTotal: l.lineTotal ?? null,
        confidence: l.confidence,
      })),
      shippingFee: scenario.shippingFee ?? null,
      otherFee: null,
      receiptTotal: scenario.receiptTotal ?? null,
      feesNote: scenario.feesNote ?? null,
      note: scenario.note ?? null,
    };
    return extractedReceiptSchema.parse(payload);
  }
}
