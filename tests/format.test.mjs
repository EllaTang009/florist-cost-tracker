// Locale formatting: dates parse as local calendar days (no UTC shift),
// timestamps render in local time, names fall back across languages.
import test from "node:test";
import assert from "node:assert/strict";
import { displayName, hasZhText, formatDate, formatDateTime } from "../src/lib/format.ts";

test("date-only strings render per locale without a day shift", () => {
  assert.equal(formatDate("2026-12-09", "zh-CN"), "2026年12月9日");
  assert.equal(formatDate("2026-12-09", "en"), "Dec 9, 2026");
  // "2026-01-01" must stay Jan 1 even in UTC-negative time zones
  assert.equal(formatDate("2026-01-01", "en"), "Jan 1, 2026");
});

test("formatDate tolerates junk and null", () => {
  assert.equal(formatDate(null, "en"), "");
  assert.equal(formatDate("", "en"), "");
  assert.equal(formatDate("not-a-date", "en"), "not-a-date");
});

test("timestamps render in local time with hour + minute", () => {
  const local = formatDateTime("2026-12-10T18:30:00.000Z", "en");
  assert.match(local, /Dec 10, 2026|Dec 11, 2026|Dec 9, 2026/); // depends on TZ
  assert.match(local, /\d{2}:\d{2}/);
  assert.match(formatDateTime("2026-12-10T18:30:00.000Z", "zh-CN"), /2026年12月/);
});

test("hasZhText detects CJK and ignores empty values", () => {
  assert.equal(hasZhText("洛杉矶花市"), true);
  assert.equal(hasZhText("UNITED WHOLESALE"), false);
  assert.equal(hasZhText(null), false);
  assert.equal(hasZhText(""), false);
});

test("displayName falls back across languages (items)", () => {
  assert.equal(displayName("zh", { nameZh: "红玫瑰", nameEn: "Red Rose" }), "红玫瑰");
  assert.equal(displayName("en", { nameZh: "红玫瑰", nameEn: "Red Rose" }), "Red Rose");
  assert.equal(displayName("en", { nameZh: "红玫瑰", nameEn: null }), "红玫瑰");
  assert.equal(displayName("zh", { nameZh: null, nameEn: "Black Tint Rose" }), "Black Tint Rose");
  assert.equal(displayName("en", { nameZh: null, nameEn: "Rose" }), "Rose");
});

test("displayName never blanks a supplier with only a primary name", () => {
  // suppliers use `name` as the primary (Chinese) field — the old bug: en
  // locale showed an empty string for UNITED WHOLESALE FLOWERS
  assert.equal(displayName("en", { name: "洛杉矶花市" }), "洛杉矶花市");
  assert.equal(displayName("zh", { name: "洛杉矶花市", nameEn: "LA Market" }), "洛杉矶花市");
  assert.equal(displayName("en", { name: "洛杉矶花市", nameEn: "LA Market" }), "LA Market");
  assert.equal(displayName("en", { name: null, nameEn: null }), "");
});
