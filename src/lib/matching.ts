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
  name: string;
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
    if (normalizeName(s.name) === q) return s.id;
    if (s.nameEn && normalizeName(s.nameEn) === q) return s.id;
  }
  for (const s of suppliers) {
    const n = normalizeName(s.name);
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

// Receipt text → item id: exact item name → exact alias → containment
// (alias inside the receipt text or the reverse). null = unmatched, the
// owner picks or quick-creates an item on the review screen.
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
  for (const it of items) {
    const n = it.nameZh ? normalizeName(it.nameZh) : "";
    const e = it.nameEn ? normalizeName(it.nameEn) : "";
    if (n.length >= 2 && q.includes(n)) return it.id;
    if (e.length >= 4 && q.includes(e)) return it.id;
    for (const a of it.aliases ?? []) {
      const al = normalizeName(a.aliasLower);
      if (al.length >= 2 && (q.includes(al) || al.includes(q))) return it.id;
    }
  }
  return null;
}

export type ExistingOrderLite = {
  id: number;
  supplierId: number;
  orderDate: string; // YYYY-MM-DD
  currency: string;
  totalBase: string; // Decimal → string
};

// Possible-duplicate warning: same supplier + same date + (nearly) the same
// total in the base currency as an order already in the books.
export function findPossibleDuplicate(
  existing: ExistingOrderLite[],
  candidate: {
    supplierId: number | null;
    orderDate: string;
    totalBase: number;
    excludeId?: number;
  }
): ExistingOrderLite | null {
  if (!candidate.supplierId || !candidate.orderDate) return null;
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
