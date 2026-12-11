// Pure recipe-draft mapping: AI suggestion → editor rows, plus the
// stem-count cross-check. No server-only imports — also exercised directly
// by node --test.
import { matchItem, isFlowerName } from "./matching.ts";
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

export function buildRecipeDraft(
  variantTitle: string,
  suggestion: RecipeSuggestion,
  items: MatchablePrismaItem[]
): RecipeDraft {
  const rows: RecipeDraftRow[] = suggestion.lines.map((l) => {
    const itemId = matchItem(l.rawItemName, items) ?? 0;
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
