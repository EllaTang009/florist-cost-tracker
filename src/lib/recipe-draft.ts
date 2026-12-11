// Pure recipe-draft mapping: AI suggestion → editor rows, plus the
// stem-count cross-check. No server-only imports — also exercised directly
// by node --test.
import { matchItem, isFlowerName, normalizeName } from "./matching.ts";
import { stemCountFromTitle } from "./ai/recipe-suggest.ts";
import type { RecipeSuggestion } from "./ai/recipe-suggest.ts";

// One pre-filled recipe row for the editor. itemId 0 = the AI named a
// material the shop does not have yet (newItemName carries its suggestion;
// the row must be resolved to a real item — or removed — before saving).
export type RecipeDraftRow = {
  itemId: number;
  rawItemName: string;
  quantity: string;
  confidence: number;
  category: "FLOWER" | "SUPPLY";
};

export type RecipeDraft = {
  rows: RecipeDraftRow[];
  // Stem count parsed from the variant title ("Small — 20 stems"), or null.
  expectedStems: number | null;
  // Σ quantities over FLOWER rows (matched or suggested).
  stemsTotal: number;
  // False when the title names a stem count and the recipe does not add up.
  stemsMatch: boolean;
};

type MatchablePrismaItem = {
  id: number;
  nameZh: string | null;
  nameEn: string | null;
  category: "FLOWER" | "SUPPLY";
  baseUnit: string;
  aliases: { alias: string; aliasLower: string }[];
};

// Loose token match for the AI draft: every meaningful word of the AI's
// name ("Black Rose", "Tinted rose 50CM") must appear inside one of the
// item's names/aliases ("rose tint black" matches). Word ORDER and
// decoration (sizes, colors spelled differently) don't matter; this prefers
// an EXISTING item over suggesting a new one while still never matching a
// completely different flower.
function tokenMatchItem(raw: string, items: MatchablePrismaItem[]): number | null {
  const tokens = raw
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return null;
  for (const it of items) {
    const names = [it.nameZh, it.nameEn, ...(it.aliases ?? []).map((a) => a.aliasLower)]
      .filter((n): n is string => !!n)
      .map((n) => normalizeName(n));
    if (names.some((n) => tokens.every((tok) => n.includes(tok)))) return it.id;
  }
  return null;
}

export function buildRecipeDraft(
  variantTitle: string,
  suggestion: RecipeSuggestion,
  items: MatchablePrismaItem[]
): RecipeDraft {
  const rows: RecipeDraftRow[] = suggestion.lines.map((l) => {
    // prefer an EXISTING item (exact name/alias first, then a loose token
    // match) over suggesting a new one
    const itemId = matchItem(l.rawItemName, items) ?? tokenMatchItem(l.rawItemName, items) ?? 0;
    const item = items.find((i) => i.id === itemId);
    const category = item ? item.category : isFlowerName(l.rawItemName) ? "FLOWER" : "SUPPLY";
    return {
      itemId,
      rawItemName: l.rawItemName,
      quantity: String(l.quantity),
      confidence: l.confidence,
      category,
    };
  });
  const expectedStems = stemCountFromTitle(variantTitle);
  const stemsTotal = rows
    .filter((r) => r.category === "FLOWER")
    .reduce((sum, r) => sum + (Number(r.quantity) || 0), 0);
  return {
    rows,
    expectedStems,
    stemsTotal,
    stemsMatch: expectedStems == null ? true : Math.abs(stemsTotal - expectedStems) < 0.001,
  };
}

export { stemCountFromTitle };
