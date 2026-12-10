// Real-world fixture: a US wholesale flower invoice (UNITED WHOLESALE
// FLOWERS, invoice #517046 — no unit column, Qty in bunches, Attribute
// column with length/color, List vs Your Price). The AI JSON was typed by
// hand from the printed document (the photo itself is NOT committed — it
// contains customer and card details). Pipeline: expected AI JSON →
// schema → draft mapping → all-lines totals.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { extractedReceiptSchema } from "../src/lib/ai/extraction.ts";
import { draftFromExtraction, draftCheckSummary } from "../src/lib/receipt-draft.ts";

const fixture = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "united-wholesale-invoice.json"), "utf8")
);

// tiny catalog: nothing on this invoice is known to the shop yet
const suppliers = [
  { id: 1, name: "洛杉矶花市", nameEn: "Los Angeles Flower Market", type: "FLOWER_MARKET" },
  { id: 2, name: "淘宝·花语包装旗舰店", nameEn: "Huayu Packaging Flagship Store", type: "ONLINE_STORE" },
];
const items = [];
let key = 0;
const nextKey = () => ++key;

function buildDraft() {
  // same pipeline as the extract route + scan client
  const parsed = extractedReceiptSchema.parse(fixture);
  return draftFromExtraction(parsed, [], suppliers, items, "USD", "2026-12-10", nextKey);
}

test("all 5 invoice lines are drafted with quantities 1/2/2/1/1", () => {
  const d = buildDraft();
  assert.equal(d.lines.length, 5);
  assert.deepEqual(
    d.lines.map((l) => Number(l.quantity)),
    [1, 2, 2, 1, 1]
  );
});

test("attributes are kept as attributes, units default to BUNCH", () => {
  const d = buildDraft();
  assert.deepEqual(d.lines.map((l) => l.attribute), ["50CM", "50CM", "WHITE", "50CM", "WHITE"]);
  for (const l of d.lines) {
    assert.equal(l.unit, "BUNCH"); // unit-less invoice → bunches, never "sheet"
    assert.equal(l.rawUnit, null);
  }
});

test("flower invoice drafts FLOWER/STEM items (not SUPPLY/PIECE)", () => {
  const d = buildDraft();
  for (const l of d.lines) {
    assert.equal(l.itemId, null);
    assert.equal(l.newCategory, "FLOWER");
    assert.equal(l.newBaseUnit, "STEM");
  }
  // names include the attribute, title-cased from the receipt text
  assert.equal(d.lines[0].newNameEn, "Rose Tint Black 50cm");
  assert.equal(d.lines[3].newNameEn, "Rose Pnk (Pink) 50cm");
  assert.equal(d.lines[4].newNameEn, "Lisianthus Premium white");
});

test("net (Your Price) is used; list prices are kept for display", () => {
  const d = buildDraft();
  assert.deepEqual(
    d.lines.map((l) => Number(l.unitPrice)),
    [35.1, 40.5, 14.4, 30.6, 25.2]
  );
  assert.deepEqual(
    d.lines.map((l) => Number(l.listPrice)),
    [39, 45, 16, 34, 28]
  );
  // lineTotal (Amount) also kept — it feeds the subtotal directly
  assert.deepEqual(
    d.lines.map((l) => Number(l.lineTotal)),
    [35.1, 81, 28.8, 30.6, 25.2]
  );
});

test("supplier drafts from the header; invoice number is captured", () => {
  const d = buildDraft();
  assert.equal(d.supplierId, null);
  // ASCII receipt name goes to the ENGLISH field, Chinese stays empty
  assert.equal(d.newSupplier?.name, "");
  assert.equal(d.newSupplier?.nameEn, "UNITED WHOLESALE FLOWERS");
  assert.equal(d.newSupplier?.type, "FLOWER_MARKET");
  assert.equal(d.invoiceNumber, "517046");
  assert.equal(d.orderDate, "2026-10-29");
  assert.equal(d.currency, "USD");
});

test("CJK supplier names land in the Chinese field, English stays empty", () => {
  const d = draftFromExtraction(
    { ...fixture, supplierRawName: "深圳玫瑰园", invoiceNumber: "42" },
    [],
    suppliers,
    items,
    "USD",
    "2026-12-10",
    nextKey
  );
  assert.equal(d.newSupplier?.name, "深圳玫瑰园");
  assert.equal(d.newSupplier?.nameEn, "");
});

test("CJK item names land in the Chinese field, ASCII ones in English", () => {
  const d = draftFromExtraction(
    {
      supplierRawName: "深圳玫瑰园",
      lines: [
        { rawItemName: "卡罗拉玫瑰", rawUnit: "扎", quantity: 5, unitPrice: 32 },
        { rawItemName: "ROSE TINT BLACK", attribute: "50CM", quantity: 1, unitPrice: 35.1 },
      ],
    },
    [],
    suppliers,
    items,
    "USD",
    "2026-12-10",
    nextKey
  );
  assert.equal(d.lines[0].newNameZh, "卡罗拉玫瑰");
  assert.equal(d.lines[0].newNameEn, "");
  assert.equal(d.lines[1].newNameZh, "");
  assert.equal(d.lines[1].newNameEn, "Rose Tint Black 50cm");
});

test("totals: ALL lines count — subtotal 200.70, list 223.00, saved 22.30", () => {
  const d = buildDraft();
  const s = draftCheckSummary(d);
  assert.equal(s.netSubtotal.toFixed(2), "200.70");
  assert.equal(s.listSubtotal.toFixed(2), "223.00");
  assert.equal(s.listSubtotal.minus(s.netSubtotal).toFixed(2), "22.30");
  assert.equal(s.grandNet.toFixed(2), "200.70"); // shipping 0
  // printed receipt total (200.70) matches the computed total
  assert.equal(s.mismatch, false);
});
