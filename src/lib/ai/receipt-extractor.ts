// Common extractor contract. "mock" (default, no API key) returns canned
// demo receipts; "openai-compatible" sends the images to a vision model.
export type ExtractRequest = {
  // The receipt image(s), already resized/compressed for the provider.
  images: { data: Buffer; mimeType: string }[];
  locale: string;
  // Mock-only: which demo scenario to play back (chosen on the scan page).
  scenario?: string;
};

export interface ReceiptExtractor {
  readonly name: "mock" | "openai-compatible";
  extract(req: ExtractRequest): Promise<import("./extraction").ExtractedReceipt>;
}
