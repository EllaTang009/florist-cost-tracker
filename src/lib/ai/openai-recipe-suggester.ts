import { ApiError } from "@/lib/api";
import { recipeSuggestionSchema, type RecipeSuggestion, type RecipeSuggestRequest } from "./recipe-suggest";
import type { RecipeSuggester } from "./recipe-suggest";

// OpenAI-compatible twin of OpenAICompatibleExtractor (receipt scanning):
// same endpoint conventions, error mapping and fence-tolerant JSON parsing.
// Sends the product text plus the public website image URL (vision models
// fetch public URLs themselves — no download/re-encode needed here).
export class OpenAICompatibleRecipeSuggester implements RecipeSuggester {
  readonly name = "openai-compatible" as const;

  constructor(
    private baseUrl: string,
    private apiKey: string,
    private model: string
  ) {}

  async suggest(req: RecipeSuggestRequest): Promise<RecipeSuggestion> {
    const { system, user } = buildRecipePrompt(req);
    const content: unknown[] = [{ type: "text", text: user }];
    if (req.imageUrl) {
      content.push({ type: "image_url", image_url: { url: req.imageUrl, detail: "high" } });
    }

    const body = {
      model: this.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content },
      ],
      temperature: 0,
      max_tokens: 1000,
    };

    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(60_000),
        });

        if (res.status === 401 || res.status === 403) {
          throw new ApiError(502, "AI_AUTH_FAILED", { status: String(res.status) });
        }
        if (res.status === 402 || res.status === 429) {
          throw new ApiError(502, "AI_QUOTA", { status: String(res.status) });
        }
        if (!res.ok) {
          throw new ApiError(502, "AI_PROVIDER_ERROR", { status: String(res.status) });
        }

        const data = (await res.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const text = data.choices?.[0]?.message?.content ?? "";
        const parsed = this.tryParse(text);
        if (parsed === null) throw new ApiError(502, "RECIPE_AI_INVALID");
        const check = recipeSuggestionSchema.safeParse(parsed);
        if (check.success) return check.data;
        throw new ApiError(502, "RECIPE_AI_INVALID");
      } catch (err) {
        if (err instanceof ApiError) {
          lastError = err;
          if (err.code === "AI_AUTH_FAILED" || err.code === "AI_QUOTA") throw err;
        } else if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
          lastError = new ApiError(504, "AI_TIMEOUT");
        } else if (err instanceof TypeError) {
          lastError = new ApiError(502, "AI_UNREACHABLE", { reason: err.message.slice(0, 120) });
        } else {
          lastError = new ApiError(502, "RECIPE_AI_INVALID");
        }
      }
    }
    throw lastError instanceof ApiError ? lastError : new ApiError(502, "RECIPE_AI_INVALID");
  }

  // Tolerates markdown fences and leading prose around the JSON object.
  private tryParse(text: string): unknown {
    for (const candidate of [text, text.replace(/^[\s\S]*?```(?:json)?\s*/, "").replace(/```[\s\S]*$/, "")]) {
      const start = candidate.indexOf("{");
      const end = candidate.lastIndexOf("}");
      if (start === -1 || end <= start) continue;
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        continue;
      }
    }
    return null;
  }
}

function buildRecipePrompt(req: RecipeSuggestRequest): { system: string; user: string } {
  const system =
    "You are a florist's assistant. Look at the product photo, title and description, " +
    "and propose which materials from the shop's list make up this bouquet size, and how much of each. " +
    'Respond ONLY with a JSON object: {"lines":[{"rawItemName":"<material name>","quantity":<number>,"confidence":<0..1>}]} ' +
    "Rules: quantities are in each material's base unit (individual stems for counted flowers). " +
    "Prefer exact names from the shop's material list. If a material is not in the list, name it in the language of the product page. " +
    "Include wrapping/packaging supplies only when the description mentions them. No prose, no markdown.";
  const items = req.items
    .map((i) => {
      const names = [i.nameEn ?? "", i.nameZh ?? ""].filter(Boolean).join(" / ");
      return `- ${names || `#${i.id}`} (${i.category.toLowerCase()}, per ${i.baseUnit})`;
    })
    .join("\n");
  const user = [
    `Product: ${req.productTitle}`,
    `Size: ${req.variantTitle}`,
    req.description ? `Description: ${req.description}` : null,
    "Shop materials:",
    items || "(none yet)",
  ]
    .filter(Boolean)
    .join("\n");
  return { system, user };
}
