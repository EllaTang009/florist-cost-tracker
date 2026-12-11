import { ApiError } from "@/lib/api";
import { MockReceiptExtractor, MOCK_SCENARIOS } from "./extraction";
import { MockRecipeSuggester } from "./recipe-suggest";
import { OpenAICompatibleExtractor } from "./openai-extractor";
import { OpenAICompatibleRecipeSuggester } from "./openai-recipe-suggester";
import type { ReceiptExtractor } from "./receipt-extractor";
import type { RecipeSuggester } from "./recipe-suggest";

export { MOCK_SCENARIOS };
export { MockReceiptExtractor } from "./extraction";
export { MockRecipeSuggester, stemCountFromTitle } from "./recipe-suggest";
export type { RecipeSuggester, RecipeSuggestRequest, RecipeSuggestion } from "./recipe-suggest";
export type { ReceiptExtractor, ExtractRequest } from "./receipt-extractor";
export type { ExtractedReceipt, ExtractedLine } from "./extraction";

// Provider selection (see .env.example):
// - AI_PROVIDER unset/"mock" or no AI_API_KEY → built-in mock extractor
//   (demo scenarios, no external calls).
// - "openai-compatible" + AI_API_KEY → any OpenAI-compatible vision API
//   (AI_BASE_URL required; AI_MODEL defaults to gpt-4o).
function providerConfig(): { provider: string; apiKey: string; baseUrl: string; model: string } {
  const provider = (process.env.AI_PROVIDER ?? "mock").trim();
  const apiKey = (process.env.AI_API_KEY ?? "").trim();
  const baseUrl = (process.env.AI_BASE_URL ?? "").trim();
  const model = (process.env.AI_MODEL ?? "").trim() || "gpt-4o";
  return { provider, apiKey, baseUrl, model };
}

function requireBaseUrl(baseUrl: string) {
  if (!baseUrl) {
    throw new ApiError(500, "AI_NOT_CONFIGURED", { missing: "AI_BASE_URL" });
  }
}

export function getExtractor(): ReceiptExtractor {
  const { provider, apiKey, baseUrl, model } = providerConfig();
  if (provider !== "openai-compatible" || !apiKey) {
    return new MockReceiptExtractor();
  }
  requireBaseUrl(baseUrl);
  return new OpenAICompatibleExtractor(baseUrl, apiKey, model);
}

// Same selection rules as the receipt extractor, for the recipe draft.
export function getRecipeSuggester(): RecipeSuggester {
  const { provider, apiKey, baseUrl, model } = providerConfig();
  if (provider !== "openai-compatible" || !apiKey) {
    return new MockRecipeSuggester();
  }
  requireBaseUrl(baseUrl);
  return new OpenAICompatibleRecipeSuggester(baseUrl, apiKey, model);
}
