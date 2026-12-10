import fs from "node:fs/promises";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { getExtractor } from "@/lib/ai";
import { isCurrency } from "@/lib/currency";

type Ctx = { params: Promise<{ id: string }> };

// Scan flow, step 2: run AI extraction on ONE uploaded ReceiptFile.
// The validated result is stored verbatim in ReceiptFile.extractedJson
// (audit) and returned to the review screen. Nothing is booked yet.
export async function POST(request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const row = await prisma.receiptFile.findUnique({ where: { id: Number(id) } });
    if (!row) throw new ApiError(404, "NOT_FOUND");

    const body = (await readJson(request).catch(() => ({}))) as {
      scenario?: string;
      locale?: string;
    };

    const original = await fs.readFile(row.storedPath).catch(() => {
      throw new ApiError(404, "NOT_FOUND");
    });
    // Keep the AI payload small but READABLE: never below ~2000px on the
    // long side (receipt text), moderate JPEG quality, EXIF auto-rotate.
    const resized = await sharp(original)
      .rotate()
      .resize({ width: 2600, height: 2600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer()
      .catch(() => {
        throw new ApiError(415, "UNSUPPORTED_TYPE", { name: row.originalName });
      });

    const extractor = getExtractor();
    const extraction = await extractor.extract({
      images: [{ data: resized, mimeType: "image/jpeg" }],
      locale: body.locale ?? "en",
      scenario: body.scenario,
    });

    // Normalize the currency code (RMB → CNY; unknown → null so the review
    // screen falls back to the base currency with a visible selector).
    let currency: string | null = null;
    const raw = (extraction.currency ?? "").trim().toUpperCase();
    if (raw === "RMB") currency = "CNY";
    else if (isCurrency(raw)) currency = raw;

    const cleaned = {
      ...extraction,
      currency: currency ?? null,
      // canonical mock/live marker for the audit trail
      provider: extractor.name,
    };

    await prisma.receiptFile.update({
      where: { id: row.id },
      data: { status: "EXTRACTED", extractedJson: cleaned },
    });

    return Response.json({ extraction: cleaned });
  });
}
