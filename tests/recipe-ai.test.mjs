// AI recipe draft: response schema, draft mapping (item matching + new-item
// suggestions), the stem-count cross-check, and the mock provider output
// (which must pass the same schema as a real AI response). DB-backed parts
// run against the dedicated test database (see tests/setup.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "./setup.mjs";

const { recipeSuggestionSchema, MockRecipeSuggester, stemCountFromTitle } = await import(
  "../src/lib/ai/recipe-suggest.ts"
);
const { buildRecipeDraft } = await import("../src/lib/recipe-draft.ts");

const MARK = `recipe-test-${Date.now()}`;

// ---------- pure schema ----------

test("recipe suggestion schema accepts a valid draft and rejects bad ones", () => {
  const ok = recipeSuggestionSchema.parse({
    lines: [
      { rawItemName: "红玫瑰", quantity: 12, confidence: 0.9 },
      { rawItemName: "Eucalyptus", quantity: "3", confidence: "0.7" },
    ],
  });
  assert.equal(ok.lines.length, 2);
  assert.equal(ok.lines[1].quantity, 3);

  // empty draft
  assert.throws(() => recipeSuggestionSchema.parse({ lines: [] }), /too_small|Expected/i);
  // non-positive quantity
  assert.throws(() =>
    recipeSuggestionSchema.parse({ lines: [{ rawItemName: "x", quantity: 0, confidence: 0.9 }] })
  );
  // confidence out of range
  assert.throws(() =>
    recipeSuggestionSchema.parse({ lines: [{ rawItemName: "x", quantity: 1, confidence: 1.5 }] })
  );
  // missing name
  assert.throws(() =>
    recipeSuggestionSchema.parse({ lines: [{ quantity: 1, confidence: 0.9 }] })
  );
});

// ---------- stem count in variant titles ----------

test("stemCountFromTitle reads counts from size titles", () => {
  assert.equal(stemCountFromTitle("Small - 20 stems"), 20);
  assert.equal(stemCountFromTitle("small – 7 stem"), 7);
  assert.equal(stemCountFromTitle("9+1"), 10);
  assert.equal(stemCountFromTitle("9 + 1"), 10);
  assert.equal(stemCountFromTitle("中号 - 15支"), 15);
  assert.equal(stemCountFromTitle("Medium"), null);
  assert.equal(stemCountFromTitle("Large bouquet"), null);
});

// ---------- mock provider ----------

test("mock suggester returns a parseable draft whose stems match a titled size", async () => {
  const mock = new MockRecipeSuggester();
  const res = await mock.suggest({
    productTitle: "Sarah Peony Bloom",
    variantTitle: "small - 20 stems",
    description: null,
    imageUrl: null,
    items: [],
  });
  const parsed = recipeSuggestionSchema.parse(res);
  const expected = stemCountFromTitle("small - 20 stems");
  const flowerStems = parsed.lines
    .filter((l) => !l.rawItemName.includes("包装纸"))
    .reduce((s, l) => s + l.quantity, 0);
  assert.equal(flowerStems, expected);
  // one deliberately low-confidence line so the double-check badge is demoable
  assert.ok(parsed.lines.some((l) => l.confidence < 0.6));
});

// ---------- draft mapping against the test database ----------

test("buildRecipeDraft matches known items, suggests new ones and checks stems", async () => {
  const rose = await prisma.item.create({
    data: { nameZh: `测试玫瑰 ${MARK}`, nameEn: "Test Rose", category: "FLOWER", baseUnit: "STEM", isActive: true },
  });
  const alias = `小花玫瑰 ${MARK}`;
  await prisma.itemAlias.create({ data: { itemId: rose.id, alias, aliasLower: alias.toLowerCase() } });
  const greenery = await prisma.item.create({
    data: { nameZh: `测试尤加利 ${MARK}`, nameEn: "Test Eucalyptus", category: "FLOWER", baseUnit: "STEM", isActive: true },
  });
  const ribbon = await prisma.item.create({
    data: { nameZh: `测试缎带 ${MARK}`, nameEn: "Test Ribbon", category: "SUPPLY", baseUnit: "METER", isActive: true },
  });
  const items = await prisma.item.findMany({ where: { isActive: true }, include: { aliases: true } });

  const suggestion = recipeSuggestionSchema.parse({
    lines: [
      // exact (normalized) match on the Chinese name
      { rawItemName: `测试玫瑰 ${MARK}`, quantity: 14, confidence: 0.9 },
      // alias match
      { rawItemName: `小花玫瑰 ${MARK}`, quantity: 2, confidence: 0.85 },
      // exact English match
      { rawItemName: "Test Eucalyptus", quantity: 4, confidence: 0.8 },
      // supply line — never counts toward stems
      { rawItemName: `测试缎带 ${MARK}`, quantity: 1.5, confidence: 0.55 },
      // the shop never bought this flower — new-material suggestion
      { rawItemName: "Peony", quantity: 4, confidence: 0.7 },
    ],
  });

  const draft = buildRecipeDraft("small - 20 stems", suggestion, items);
  assert.equal(draft.rows[0].itemId, rose.id);
  assert.equal(draft.rows[1].itemId, rose.id);
  assert.equal(draft.rows[2].itemId, greenery.id);
  assert.equal(draft.rows[3].itemId, ribbon.id);
  assert.equal(draft.rows[4].itemId, 0);
  assert.equal(draft.rows[4].rawItemName, "Peony");
  assert.equal(draft.rows[4].category, "FLOWER");

  // flowers: 14 + 2 + 4 + 4(new) = 24 ≠ 20 → mismatch flagged, supplies excluded
  assert.equal(draft.expectedStems, 20);
  assert.equal(draft.stemsTotal, 24);
  assert.equal(draft.stemsMatch, false);

  // trimming the main flower makes the draft add up to the title's count
  const fixed = buildRecipeDraft(
    "small - 20 stems",
    { lines: suggestion.lines.map((l, i) => (i === 0 ? { ...l, quantity: 10 } : l)) },
    items
  );
  assert.equal(fixed.stemsTotal, 20);
  assert.equal(fixed.stemsMatch, true);

  // a title without a stem count never warns
  const untitled = buildRecipeDraft("Medium", suggestion, items);
  assert.equal(untitled.expectedStems, null);
  assert.equal(untitled.stemsMatch, true);
});

test("AI draft prefers existing items (token match) before new-item suggestions", async () => {
  // the shop remembers "rose tint black" from an old invoice; the AI calls
  // it "Black Rose" — a loose token match keeps the existing item
  const black = await prisma.item.create({
    data: { nameZh: `测试黑玫瑰 ${MARK}`, nameEn: "rose tint black", category: "FLOWER", baseUnit: "STEM", isActive: true },
  });
  const items = await prisma.item.findMany({ where: { isActive: true }, include: { aliases: true } });

  const suggestion = recipeSuggestionSchema.parse({
    lines: [
      // word order + decoration ("Black Rose" vs "rose tint black") still match
      { rawItemName: "Black Rose", quantity: 9, confidence: 0.9 },
      // a different flower must NOT match — new-material suggestion instead
      { rawItemName: "White Rose", quantity: 1, confidence: 0.9 },
    ],
  });
  const draft = buildRecipeDraft("9+1", suggestion, items);
  assert.equal(draft.rows[0].itemId, black.id);
  assert.equal(draft.rows[0].category, "FLOWER");
  assert.equal(draft.rows[1].itemId, 0);
  assert.equal(draft.rows[1].rawItemName, "White Rose");

  // stems still add up (9 matched + 1 suggested flower = 10 = "9+1")
  assert.equal(draft.expectedStems, 10);
  assert.equal(draft.stemsTotal, 10);
  assert.equal(draft.stemsMatch, true);

  await prisma.item.delete({ where: { id: black.id } });
});
