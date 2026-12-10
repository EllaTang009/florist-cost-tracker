// CSV export: UTF-8 BOM (Excel opens Chinese text correctly), escaping.
import test from "node:test";
import assert from "node:assert/strict";
import { csvEscape, toCSV } from "../src/lib/csv.ts";

test("CSV starts with a UTF-8 BOM and keeps Chinese readable", () => {
  const csv = toCSV(["商品", "Spend"], [["红玫瑰", "44.00"]]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("红玫瑰"));
  assert.ok(csv.endsWith("\r\n"));
});

test("values with commas, quotes or newlines are quoted and escaped", () => {
  assert.equal(csvEscape("plain"), "plain");
  assert.equal(csvEscape("rose, pink"), '"rose, pink"');
  assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
  assert.equal(csvEscape("two\nlines"), '"two\nlines"');
  assert.equal(csvEscape(44.5), "44.5");
  assert.equal(csvEscape(null), "");
});
