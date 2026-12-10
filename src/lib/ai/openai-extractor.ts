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
    const content: unknown[] = [
      { type: "text", text: user },
      // "high" detail: the model reads small printed/handwritten receipt
      // text tile-by-tile instead of one downscaled pass.
      ...req.images.map((img) => ({
        type: "image_url",
        image_url: {
          url: `data:${img.mimeType};base64,${img.data.toString("base64")}`,
          detail: "high",
        },
      })),
    ];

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
      try {
        const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify(body),
          // vision + high detail can take a while, but never hang forever
          signal: AbortSignal.timeout(120_000),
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
        if (parsed === null) {
          throw new ApiError(502, "EXTRACTION_INVALID");
        }
        const check = extractedReceiptSchema.safeParse(parsed);
        if (check.success) return check.data;
        throw new ApiError(502, "EXTRACTION_INVALID");
      } catch (err) {
        if (err instanceof ApiError) {
          lastError = err;
          // auth/quota failures will not improve on retry — surface now
          if (err.code === "AI_AUTH_FAILED" || err.code === "AI_QUOTA") throw err;
        } else if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
          lastError = new ApiError(504, "AI_TIMEOUT");
        } else if (err instanceof TypeError) {
          // fetch-level failure: DNS, connect, TLS — the provider is down
          lastError = new ApiError(502, "AI_UNREACHABLE", { reason: err.message.slice(0, 120) });
        } else {
          lastError = new ApiError(502, "EXTRACTION_FAILED");
        }
      }
    }
    throw lastError instanceof ApiError
      ? lastError
      : new ApiError(502, "EXTRACTION_FAILED");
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
