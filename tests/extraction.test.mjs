// The extraction response schema shared by every provider, plus the mock
// provider output (which must pass the same schema as a real AI response).
import test from "node:test";
import assert from "node:assert/strict";
import { extractedReceiptSchema, MockReceiptExtractor, MOCK_SCENARIOS } from "../src/lib/ai/extraction.ts";

const valid = {
  supplierRawName: "Los Angeles Flower Market",
  orderDate: "2026-12-08",
  currency: "USD",
  lines: [
    { rawItemName: "卡罗拉玫瑰", rawUnit: "扎", quantity: 5, unitPrice: 32, confidence: 0.95 },
  ],
  shippingFee: 12,
  otherFee: null,
  feesNote: "cash",
  note: null,
};

test("a realistic response passes", () => {
  const r = extractedReceiptSchema.safeParse(valid);
  assert.equal(r.success, true);
});

test("missing lines array, bad date or out-of-range confidence fail", () => {
  assert.equal(extractedReceiptSchema.safeParse({ ...valid, lines: [] }).success, false);
  assert.equal(
    extractedReceiptSchema.safeParse({ ...valid, orderDate: "12/08/2026" }).success,
    false
  );
  assert.equal(
    extractedReceiptSchema.safeParse({
      ...valid,
      lines: [{ ...valid.lines[0], confidence: 1.5 }],
    }).success,
    false
  );
  assert.equal(
    extractedReceiptSchema.safeParse({
      ...valid,
      lines: [{ rawItemName: "x", quantity: 0 }],
    }).success,
    false
  );
});

test("numbers-as-strings are coerced (LLMs love strings)", () => {
  const r = extractedReceiptSchema.safeParse({
    ...valid,
    lines: [{ rawItemName: "x", quantity: "5", unitPrice: "3.2", confidence: "0.9" }],
  });
  assert.equal(r.success, true);
  if (r.success) assert.equal(r.data.lines[0].quantity, 5);
});

test("mock provider: both scenarios pass the schema and cover the demo cases", async () => {
  const extractor = new MockReceiptExtractor();
  assert.equal(extractor.name, "mock");
  assert.equal(MOCK_SCENARIOS.length, 2);

  const usd = await extractor.extract({ images: [], locale: "en", scenario: "market-usd" });
  const cny = await extractor.extract({ images: [], locale: "zh-CN", scenario: "taobao-cny" });
  assert.equal(extractedReceiptSchema.safeParse(usd).success, true);
  assert.equal(extractedReceiptSchema.safeParse(cny).success, true);

  // realistic data: exact catalog/alias names, an unknown item, a boxed
  // flower line, a shipping fee and a printed receipt total
  assert.equal(usd.currency, "USD");
  assert.ok(usd.lines.some((l) => l.rawItemName === "卡罗拉" && l.attribute === "50CM")); // exact alias + variant
  assert.ok(usd.lines.some((l) => l.rawItemName === "尤加利" && l.rawUnit === "箱")); // factor needed
  assert.ok(usd.lines.some((l) => l.rawItemName === "绣球")); // unknown item
  assert.ok(usd.lines.some((l) => l.rawUnit === "扎" && l.unitPrice != null));
  assert.ok(usd.lines.some((l) => l.listPrice != null)); // wholesale list pricing
  assert.equal(usd.shippingFee, 12);
  // checks out: 160+85+72+72+12 = 401
  assert.equal(usd.receiptTotal, 401);
  assert.equal(usd.totalSaved, 28);

  assert.equal(cny.currency, "CNY");
  assert.equal(cny.shippingFee, 8);
  assert.equal(cny.invoiceNumber, "817392556331");
  // deliberately ≠ lines+fees (229.8 + 8 = 237.8 vs printed 238): the
  // review screen's cross-check warning has something to show
  assert.equal(cny.receiptTotal, 238);
  const sum = cny.lines.reduce(
    (acc, l) => acc + (l.lineTotal ?? (l.unitPrice ?? 0) * (l.quantity ?? 0)),
    0
  );
  assert.equal(sum, 229.8);
  assert.ok(cny.lines.some((l) => (l.confidence ?? 1) < 0.7)); // low-confidence line
});

test("mock provider: unknown scenario falls back to the USD market receipt", async () => {
  const extractor = new MockReceiptExtractor();
  const r = await extractor.extract({ images: [], locale: "en", scenario: "nope" });
  assert.equal(r.currency, "USD");
});
