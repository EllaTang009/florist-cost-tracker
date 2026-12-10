// Supplier/item matching (exact name/alias ONLY for items — fuzzy receipt
// text never auto-books a line; containment only powers suggestions) and
// the possible-duplicate check used on the review screen.
import test from "node:test";
import assert from "node:assert/strict";
import {
  matchSupplier,
  matchItem,
  suggestItems,
  isFlowerName,
  findPossibleDuplicate,
} from "../src/lib/matching.ts";

const suppliers = [
  { id: 1, name: "洛杉矶花市", nameEn: "Los Angeles Flower Market" },
  { id: 2, name: "淘宝·花语包装旗舰店", nameEn: "Huayu Packaging Flagship Store" },
];

const items = [
  {
    id: 10,
    nameZh: "红玫瑰",
    nameEn: "Red Rose",
    aliases: [
      { alias: "卡罗拉", aliasLower: "卡罗拉" },
      { alias: "玫瑰", aliasLower: "玫瑰" },
    ],
  },
  {
    id: 11,
    nameZh: "韩式包装纸",
    nameEn: "Korean Wrapping Paper",
    aliases: [{ alias: "韩式纸", aliasLower: "韩式纸" }],
  },
];

test("supplier: exact Chinese name, exact English name", () => {
  assert.equal(matchSupplier("洛杉矶花市", suppliers), 1);
  assert.equal(matchSupplier("Los Angeles Flower Market", suppliers), 1);
});

test("supplier: punctuation, case and containment still match", () => {
  assert.equal(matchSupplier("淘宝 花语包装旗舰店", suppliers), 2);
  assert.equal(matchSupplier("LOS ANGELES FLOWER MARKET — STALL 12", suppliers), 1);
  assert.equal(matchSupplier("花语包装旗舰店", suppliers), 2);
});

test("supplier: unknown name returns null", () => {
  assert.equal(matchSupplier("Whole Flowers Inc", suppliers), null);
  assert.equal(matchSupplier("", suppliers), null);
});

test("item: exact name and exact alias match", () => {
  assert.equal(matchItem("红玫瑰", items), 10);
  assert.equal(matchItem("Korean Wrapping Paper", items), 11);
  assert.equal(matchItem("卡罗拉", items), 10);
});

test("item: receipt text containing the name/alias does NOT auto-match", () => {
  // fuzzy receipt text must never be booked to a possibly-wrong item
  assert.equal(matchItem("卡罗拉玫瑰 50cm", items), null);
  assert.equal(matchItem("韩式包装纸雾面款", items), null);
  assert.equal(matchItem("Eucalyptus BUNCH", [{ id: 12, nameZh: "尤加利叶", nameEn: "Eucalyptus", aliases: [] }]), null);
});

test("item: suggestions rank containment candidates without selecting them", () => {
  const hits = suggestItems("卡罗拉玫瑰 50cm", items, 5);
  assert.equal(hits[0]?.id, 10); // alias 卡罗拉 inside the raw text
  assert.ok(suggestItems("韩式包装纸雾面款", items, 5).some((i) => i.id === 11));
  assert.deepEqual(suggestItems("绣球", items, 5), []); // nothing contains it
  assert.equal(suggestItems("", items, 5).length, 0);
});

test("item: unknown item returns null (unmatched → new-item draft)", () => {
  assert.equal(matchItem("绣球", items), null);
  assert.equal(matchItem("太空棉收纳袋", items), null);
  assert.equal(matchItem("", items), null);
});

test("duplicate check: same supplier + date + total warns", () => {
  const orders = [
    { id: 7, supplierId: 1, orderDate: "2026-12-08", currency: "USD", totalBase: "1577.00" },
  ];
  assert.equal(
    findPossibleDuplicate(orders, { supplierId: 1, orderDate: "2026-12-08", totalBase: 1577 })?.id,
    7
  );
  assert.equal(
    findPossibleDuplicate(orders, { supplierId: 1, orderDate: "2026-12-08", totalBase: 1577.005 })?.id,
    7 // within a cent
  );
});

test("duplicate check: same supplier + invoice number warns regardless of date/total", () => {
  const orders = [
    { id: 7, supplierId: 1, orderDate: "2026-12-08", currency: "USD", totalBase: "1577.00", invoiceNumber: "517046" },
  ];
  assert.equal(
    findPossibleDuplicate(orders, {
      supplierId: 1,
      orderDate: "2026-12-15",
      totalBase: 999,
      invoiceNumber: "517046",
    })?.id,
    7
  );
  // different invoice number → falls back to date+total
  assert.equal(
    findPossibleDuplicate(orders, {
      supplierId: 1,
      orderDate: "2026-12-15",
      totalBase: 999,
      invoiceNumber: "517047",
    }),
    null
  );
});

test("flower-name hints decide the new-item default category", () => {
  assert.equal(isFlowerName("ROSE TINT BLACK"), true);
  assert.equal(isFlowerName("STOCK WHITE"), true);
  assert.equal(isFlowerName("LISIANTHUS PREMIUM"), true);
  assert.equal(isFlowerName("尤加利"), true);
  assert.equal(isFlowerName("太空棉收纳袋"), false);
  assert.equal(isFlowerName("韩式包装纸"), false);
});

test("duplicate check: different supplier/date/total does not warn", () => {
  const orders = [
    { id: 7, supplierId: 1, orderDate: "2026-12-08", currency: "USD", totalBase: "1577.00" },
  ];
  assert.equal(findPossibleDuplicate(orders, { supplierId: 2, orderDate: "2026-12-08", totalBase: 1577 }), null);
  assert.equal(findPossibleDuplicate(orders, { supplierId: 1, orderDate: "2026-12-09", totalBase: 1577 }), null);
  assert.equal(findPossibleDuplicate(orders, { supplierId: 1, orderDate: "2026-12-08", totalBase: 1500 }), null);
  assert.equal(findPossibleDuplicate(orders, { supplierId: null, orderDate: "2026-12-08", totalBase: 1577 }), null);
});
