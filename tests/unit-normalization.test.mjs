// Unit normalization for the scan flow (receipt words -> canonical units).
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeUnit } from "../src/lib/matching.ts";
import { factorMustBeInteger, COUNTABLE_BASE_UNITS } from "../src/lib/units.ts";

test("Chinese bundle words normalize to BUNCH", () => {
  assert.equal(normalizeUnit("扎"), "BUNCH");
  assert.equal(normalizeUnit("束"), "BUNCH");
  assert.equal(normalizeUnit("把"), "BUNCH");
  assert.equal(normalizeUnit(" 捆。"), "BUNCH");
});

test("English bundle words normalize to BUNCH", () => {
  assert.equal(normalizeUnit("bunch"), "BUNCH");
  assert.equal(normalizeUnit("Bunches"), "BUNCH");
  assert.equal(normalizeUnit("bundle"), "BUNCH");
});

test("stems, sheets, rolls, meters, blocks, pieces, boxes, packs", () => {
  assert.equal(normalizeUnit("支"), "STEM");
  assert.equal(normalizeUnit("枝"), "STEM");
  assert.equal(normalizeUnit("stems"), "STEM");
  assert.equal(normalizeUnit("张"), "SHEET");
  assert.equal(normalizeUnit("sheets"), "SHEET");
  assert.equal(normalizeUnit("卷"), "ROLL");
  assert.equal(normalizeUnit("roll"), "ROLL");
  assert.equal(normalizeUnit("米"), "METER");
  assert.equal(normalizeUnit("M"), "METER");
  assert.equal(normalizeUnit("码"), "METER");
  assert.equal(normalizeUnit("块"), "BLOCK");
  assert.equal(normalizeUnit("个"), "PIECE");
  assert.equal(normalizeUnit("只"), "PIECE");
  assert.equal(normalizeUnit("pcs"), "PIECE");
  assert.equal(normalizeUnit("包"), "PACK");
  assert.equal(normalizeUnit("箱"), "BOX");
});

test("full-width and punctuation litter is tolerated", () => {
  assert.equal(normalizeUnit("　扎 "), "BUNCH"); // full-width space
  assert.equal(normalizeUnit("BUNCH."), "BUNCH");
});

test("unknown unit words return null (kept as rawUnit on the line)", () => {
  assert.equal(normalizeUnit("筐"), null);
  assert.equal(normalizeUnit("公斤"), null);
  assert.equal(normalizeUnit(""), null);
});

test("countable base units need whole-number factors, measurable ones don't", () => {
  assert.deepEqual([...COUNTABLE_BASE_UNITS], ["STEM", "SHEET", "PIECE", "BLOCK"]);
  assert.equal(factorMustBeInteger("STEM"), true);
  assert.equal(factorMustBeInteger("SHEET"), true);
  assert.equal(factorMustBeInteger("PIECE"), true);
  assert.equal(factorMustBeInteger("BLOCK"), true);
  assert.equal(factorMustBeInteger("METER"), false); // 1 roll = 22.86 m
  assert.equal(factorMustBeInteger("ROLL"), false);
  assert.equal(factorMustBeInteger("BUNCH"), false);
});
