import { z } from "zod";

// ---------- recipe draft suggestion (AI) ----------
// The model looks at the product photo / title / website description and
// proposes what a size ("Small — 20 stems", "9+1") is made of. The draft
// NEVER touches the database: it only pre-fills the recipe editor rows and
// the owner confirms by saving. Kept self-contained (zod only) so
// node --test can exercise the schema and the mock provider directly.

export const recipeSuggestionLineSchema = z.object({
  // Material name as the model read it ("红玫瑰", "Eucalyptus") — matched
  // against the shop's items server-side; unmatched names become
  // new-material suggestions.
  rawItemName: z.string().trim().min(1),
  // Quantity in the material's base unit (stems for counted flowers).
  quantity: z.coerce.number().positive(),
  // 0..1 — low values surface a "double-check" highlight on the row.
  confidence: z.coerce.number().min(0).max(1),
});

export const recipeSuggestionSchema = z.object({
  lines: z.array(recipeSuggestionLineSchema).min(1),
});

export type RecipeSuggestionLine = z.infer<typeof recipeSuggestionLineSchema>;
export type RecipeSuggestion = z.infer<typeof recipeSuggestionSchema>;

export type RecipeSuggestRequest = {
  productTitle: string;
  variantTitle: string;
  description: string | null;
  // Public website image URL — the openai-compatible provider passes it to
  // the vision model directly; the mock ignores it.
  imageUrl: string | null;
  items: {
    id: number;
    nameZh: string | null;
    nameEn: string | null;
    category: "FLOWER" | "SUPPLY";
    baseUnit: string;
  }[];
};

export interface RecipeSuggester {
  readonly name: "mock" | "openai-compatible";
  suggest(req: RecipeSuggestRequest): Promise<RecipeSuggestion>;
}

// Stem count encoded in a size title — "Small — 20 stems" → 20, "9+1" → 10
// (a 9-stem bunch plus one head, the common wrapped-bouquet shorthand),
// "Medium" → null (no count to check against).
export function stemCountFromTitle(title: string): number | null {
  const t = title.normalize("NFKC").toLowerCase();
  const m = t.match(/(\d+)\s*(?:stems?|支|枝|根)/);
  if (m) return Number(m[1]);
  const plus = t.match(/^(\d+)\s*\+\s*(\d+)$/);
  if (plus) return Number(plus[1]) + Number(plus[2]);
  return null;
}

// ---------- mock provider ----------
// Deterministic draft that mimics a good model: the main flower and the
// greenery split the stem count named in the size title (so the stem check
// passes), plus one wrapping-supply line with low confidence so the
// "double-check" highlight can be demonstrated without any external API.
export class MockRecipeSuggester implements RecipeSuggester {
  readonly name = "mock" as const;

  async suggest(req: RecipeSuggestRequest): Promise<RecipeSuggestion> {
    const expected = stemCountFromTitle(req.variantTitle);
    const lines: RecipeSuggestionLine[] = [
      { rawItemName: "红玫瑰", quantity: expected == null ? 9 : Math.max(1, Math.round(expected * 0.7)), confidence: 0.9 },
      { rawItemName: "尤加利", quantity: expected == null ? 3 : Math.max(1, expected - Math.max(1, Math.round(expected * 0.7))), confidence: 0.75 },
      { rawItemName: "韩式包装纸", quantity: 1, confidence: 0.5 },
    ];
    return { lines };
  }
}
