// Pure matching helpers for the receipt-scan review flow.
// No server-only imports — also used by client components and node --test.

import type { Unit } from "@prisma/client";

// Free receipt text ("卡罗拉玫瑰", "LA Flower Market #12", "bunches")
// → comparable keys: lowercase, trimmed, full-width → half-width,
// punctuation and whitespace removed.
export function normalizeName(input: string): string {
  return input
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\u3000]+/g, "")
    .replace(/[·・.,，。、()（）\[\]【】\-–—#№'"“”"*]/g, "");
}

export function normalizeUnit(raw: string): Unit | null {
  const key = raw
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[\s\u3000]+/g, "")
    .replace(/[.。,，:：!！?？*]+$/, "")
    .replace(/^(约|计|共)/, "");
  if (!key) return null;
  // Longest tokens first so e.g. "包装纸" is never hit by partial matches —
  // map keys are unit words only, so a plain lookup is enough after cleanup.
  const map: Record<string, Unit> = {
    扎: "BUNCH",
    束: "BUNCH",
    把: "BUNCH",
    捆: "BUNCH",
    bunch: "BUNCH",
    bunches: "BUNCH",
    bundle: "BUNCH",
    bundles: "BUNCH",
    支: "STEM",
    枝: "STEM",
    根: "STEM",
    stem: "STEM",
    stems: "STEM",
    包: "PACK",
    袋: "PACK",
    pack: "PACK",
    packs: "PACK",
    bag: "PACK",
    bags: "PACK",
    张: "SHEET",
    sheet: "SHEET",
    sheets: "SHEET",
    卷: "ROLL",
    roll: "ROLL",
    rolls: "ROLL",
    米: "METER",
    meter: "METER",
    meters: "METER",
    m: "METER",
    码: "METER",
    yard: "METER",
    yards: "METER",
    块: "BLOCK",
    block: "BLOCK",
    blocks: "BLOCK",
    个: "PIECE",
    只: "PIECE",
    枚: "PIECE",
    piece: "PIECE",
    pieces: "PIECE",
    pcs: "PIECE",
    pc: "PIECE",
    箱: "BOX",
    box: "BOX",
    boxes: "BOX",
    case: "BOX",
  };
  if (map[key]) return map[key];
  // Plural/romanized Chinese like "zha" or trailing 儿 — try suffix trim.
  if (key.endsWith("儿") && map[key.slice(0, -1)]) return map[key.slice(0, -1)];
  return null;
}

export type MatchableSupplier = {
  id: number;
  // nullable — US wholesale receipts only carry an English name
  name: string | null;
  nameEn?: string | null;
};

// Receipt text → supplier id. Exact (normalized) name or English name first,
// then a containment match in either direction (long enough to be meaningful).
export function matchSupplier(
  raw: string,
  suppliers: MatchableSupplier[]
): number | null {
  const q = normalizeName(raw);
  if (!q) return null;
  for (const s of suppliers) {
    if (s.name && normalizeName(s.name) === q) return s.id;
    if (s.nameEn && normalizeName(s.nameEn) === q) return s.id;
  }
  for (const s of suppliers) {
    const n = s.name ? normalizeName(s.name) : "";
    const e = s.nameEn ? normalizeName(s.nameEn) : "";
    if (n.length >= 4 && (q.includes(n) || n.includes(q))) return s.id;
    if (e.length >= 4 && (q.includes(e) || e.includes(q))) return s.id;
  }
  return null;
}

export type MatchableItem = {
  id: number;
  nameZh?: string | null;
  nameEn?: string | null;
  aliases?: { alias: string; aliasLower: string }[];
};

// Receipt text → item id: EXACT normalized matches only (item name or
// alias). Anything fuzzy must be confirmed by a human — auto-selecting a
// "similar" item would silently book the wrong flower. Unmatched lines get
// a new-item draft (or an explicit suggestion pick) on the review screen.
export function matchItem(raw: string, items: MatchableItem[]): number | null {
  const q = normalizeName(raw);
  if (!q) return null;
  for (const it of items) {
    if (it.nameZh && normalizeName(it.nameZh) === q) return it.id;
    if (it.nameEn && normalizeName(it.nameEn) === q) return it.id;
  }
  for (const it of items) {
    for (const a of it.aliases ?? []) {
      if (normalizeName(a.aliasLower) === q) return it.id;
    }
  }
  return null;
}

// Fuzzy candidates for an unmatched line — NEVER auto-selected, only shown
// as buttons the owner can pick explicitly.
export function suggestItems(
  raw: string,
  items: MatchableItem[],
  limit = 5
): MatchableItem[] {
  const q = normalizeName(raw);
  if (!q || q.length < 2) return [];
  const scored: { item: MatchableItem; score: number }[] = [];
  for (const it of items) {
    const names = [
      it.nameZh ? normalizeName(it.nameZh) : "",
      it.nameEn ? normalizeName(it.nameEn) : "",
      ...(it.aliases ?? []).map((a) => normalizeName(a.aliasLower)),
    ].filter(Boolean);
    let best = 0;
    for (const n of names) {
      let score = 0;
      if (n && (q.includes(n) || n.includes(q))) {
        // containment: closer names score higher
        score = 2 - Math.abs(n.length - q.length) / (n.length + q.length);
      }
      if (score > best) best = score;
    }
    if (best > 0) scored.push({ item: it, score: best });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.item);
}

export type ExistingOrderLite = {
  id: number;
  supplierId: number;
  orderDate: string; // YYYY-MM-DD
  currency: string;
  totalBase: string; // Decimal → string
  invoiceNumber?: string | null;
};

// Possible-duplicate warning. Two rules:
// 1. Same supplier + same invoice number → duplicate (the invoice number is
//    printed by the supplier and is unique per document).
// 2. Same supplier + same date + (nearly) the same total in the base
//    currency as an order already in the books.
export function findPossibleDuplicate(
  existing: ExistingOrderLite[],
  candidate: {
    supplierId: number | null;
    orderDate: string;
    totalBase: number;
    invoiceNumber?: string | null;
    excludeId?: number;
  }
): ExistingOrderLite | null {
  if (!candidate.supplierId) return null;
  const inv = (candidate.invoiceNumber ?? "").trim().toLowerCase();
  for (const o of existing) {
    if (o.id === candidate.excludeId || o.supplierId !== candidate.supplierId) continue;
    const oInv = (o.invoiceNumber ?? "").trim().toLowerCase();
    if (inv && oInv && inv === oInv) return o;
  }
  if (!candidate.orderDate) return null;
  return (
    existing.find(
      (o) =>
        o.id !== candidate.excludeId &&
        o.supplierId === candidate.supplierId &&
        o.orderDate === candidate.orderDate &&
        Math.abs(Number(o.totalBase) - candidate.totalBase) < 0.01
    ) ?? null
  );
}

// Flower-ish receipt names → default new items to category FLOWER with base
// unit STEM instead of SUPPLY/PIECE. Keyword list over EN + ZH names covers
// what a small wholesaler actually sells; anything unknown still defaults
// to supplies, and the owner can always change the category on the review
// screen.
const FLOWER_NAME_HINTS = [
  // english
  "rose", "carnation", "lily", "tulip", "lisianthus", "stock", "eucalyptus",
  "hydrangea", "peony", "chrysanthemum", "mum", "sunflower", "daisy",
  "orchid", "gyp", "baby's breath", "babys breath", "statice", "delphinium",
  "snapdragon", "ranunculus", "anemone", "alstroemeria", "gerbera", "iris",
  "freesia", "aster", "fern", "greenery", "foliage", "filler", "wax flower",
  "leaf", "leatherleaf", "salal", "ruscus", "pittosporum", "hypericum",
  "protea", "solidago", "limonium", "matricaria", "chamomile", "clematis",
  // chinese
  "玫瑰", "康乃馨", "百合", "郁金香", "洋桔梗", "桔梗", "紫罗兰", "尤加利",
  "绣球", "芍药", "牡丹", "菊花", "小菊", "向日葵", "雏菊", "兰花", "满天星",
  "勿忘我", "洋甘菊", "非洲菊", "鸢尾", "小苍兰", "龙胆", "叶", "草", "枝",
];

export function isFlowerName(raw: string): boolean {
  const q = raw.toLowerCase();
  return FLOWER_NAME_HINTS.some((h) => q.includes(h.trim().toLowerCase()));
}
