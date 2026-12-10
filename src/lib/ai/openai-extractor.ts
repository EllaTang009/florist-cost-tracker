import { ApiError } from "@/lib/api";
import { extractedReceiptSchema, type ExtractedReceipt } from "./extraction";
import { buildPrompt } from "./prompt";
import type { ExtractRequest, ReceiptExtractor } from "./receipt-extractor";

// Any OpenAI-compatible chat/vision API (OpenAI, or a self-hosted gateway).
// No URL or model name is hard-coded — both come from env:
//   AI_PROVIDER=openai-compatible, AI_API_KEY, AI_BASE_URL, AI_MODEL
export class OpenAICompatibleExtractor implements ReceiptExtractor {
  readonly name = "openai-compatible" as const;

  constructor(
    private baseUrl: string,
    private apiKey: string,
    private model: string
  ) {}

  async extract(req: ExtractRequest): Promise<ExtractedReceipt> {
    const { system, user } = await buildPrompt();
    const content: unknown[] = [{ type: "text", text: user }];
    for (const img of req.images) {
      content.push({
        type: "image_url",
        image_url: { url: `data:${img.mimeType};base64,${img.data.toString("base64")}` },
      });
    }

    const body = {
      model: this.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content },
      ],
      temperature: 0,
      max_tokens: 2000,
    };

    // One retry: vision models occasionally emit a stray fence or truncate.
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        lastError = new ApiError(502, "AI_PROVIDER_ERROR", { status: String(res.status) });
        continue;
      }
      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = data.choices?.[0]?.message?.content ?? "";
      const parsed = this.tryParse(text);
      if (parsed === null) {
        lastError = new ApiError(502, "EXTRACTION_INVALID");
        continue;
      }
      const check = extractedReceiptSchema.safeParse(parsed);
      if (check.success) return check.data;
      lastError = new ApiError(502, "EXTRACTION_INVALID");
    }
    throw lastError instanceof ApiError
      ? lastError
      : new ApiError(502, "EXTRACTION_FAILED");
  }

  // Tolerates markdown fences and leading prose around the JSON object.
  private tryParse(text: string): unknown {
    const cleaned = text
      .replace(/^[\s\S]*?```(?:json)?\s*/m, (m) => (text.includes("```") ? "" : m))
      .replace(/```[\s\S]*$/m, "");
    for (const candidate of [cleaned, text]) {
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
