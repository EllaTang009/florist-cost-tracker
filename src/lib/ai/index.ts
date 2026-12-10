import { ApiError } from "@/lib/api";
import { MockReceiptExtractor, MOCK_SCENARIOS } from "./extraction";
import { OpenAICompatibleExtractor } from "./openai-extractor";
import type { ReceiptExtractor } from "./receipt-extractor";

export { MOCK_SCENARIOS };
export { MockReceiptExtractor } from "./extraction";
export type { ReceiptExtractor, ExtractRequest } from "./receipt-extractor";
export type { ExtractedReceipt, ExtractedLine } from "./extraction";

// Provider selection (see .env.example):
// - AI_PROVIDER unset/"mock" or no AI_API_KEY → built-in mock extractor
//   (demo scenarios, no external calls).
// - "openai-compatible" + AI_API_KEY → any OpenAI-compatible vision API
//   (AI_BASE_URL required; AI_MODEL defaults to gpt-4o).
export function getExtractor(): ReceiptExtractor {
  const provider = (process.env.AI_PROVIDER ?? "mock").trim();
  const apiKey = (process.env.AI_API_KEY ?? "").trim();
  if (provider !== "openai-compatible" || !apiKey) {
    return new MockReceiptExtractor();
  }
  const baseUrl = (process.env.AI_BASE_URL ?? "").trim();
  if (!baseUrl) {
    throw new ApiError(500, "AI_NOT_CONFIGURED", { missing: "AI_BASE_URL" });
  }
  const model = (process.env.AI_MODEL ?? "").trim() || "gpt-4o";
  return new OpenAICompatibleExtractor(baseUrl, apiKey, model);
}
