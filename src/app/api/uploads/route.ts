import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute } from "@/lib/api";

// Receipt photo/screenshot upload (scan flow, step 1).
// - Max 10 MB per image; JPG/PNG/WebP/HEIC (iPhone).
// - HEIC is converted to JPEG server-side (browsers cannot display HEIC);
//   oversized photos are resized so the AI payload stays small.
// - Nothing is analyzed or saved into the books here — files land as
//   ReceiptFile rows with status UPLOADED and are linked to an order only
//   after the owner confirms the review.

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 10;
const MAX_SIDE = 2000;
const COMPRESS_OVER_BYTES = 1.5 * 1024 * 1024;

const ALLOWED = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "", // some phones send HEIC with no mime; extension checked below
]);

function guessMime(name: string): string {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".heic" || ext === ".heif") return "image/heic";
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

export async function POST(request: Request) {
  return handleRoute(async () => {
    const form = await request.formData().catch(() => {
      throw new ApiError(400, "VALIDATION");
    });
    const files = form.getAll("files").filter((f): f is File => f instanceof File);
    if (files.length === 0) throw new ApiError(400, "NO_FILE");
    if (files.length > MAX_FILES) throw new ApiError(400, "TOO_MANY_FILES");

    const uploadDir = process.env.UPLOAD_DIR ?? "./uploads";
    await fs.mkdir(uploadDir, { recursive: true });

    const out = [];
    for (const file of files) {
      if (file.size > MAX_BYTES) {
        throw new ApiError(413, "FILE_TOO_LARGE", { name: file.name, max: "10 MB" });
      }
      const mime = file.type || guessMime(file.name);
      const ext = path.extname(file.name).toLowerCase();
      const isHeic =
        mime === "image/heic" ||
        mime === "image/heif" ||
        ext === ".heic" ||
        ext === ".heif";
      if (!ALLOWED.has(mime)) {
        throw new ApiError(415, "UNSUPPORTED_TYPE", { name: file.name });
      }

      const buf = Buffer.from(await file.arrayBuffer());
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      // storedPath is always a web-viewable image (JPEG/PNG/WebP); HEIC and
      // oversized photos are converted/resized, the original kept for audit.
      let storedBuf: Buffer = buf;
      let converted = false;
      try {
        const meta = await sharp(buf).metadata();
        if (isHeic) {
          storedBuf = await sharp(buf).rotate().jpeg({ quality: 85 }).toBuffer();
          converted = true;
        } else if (
          (meta.width ?? 0) > MAX_SIDE ||
          (meta.height ?? 0) > MAX_SIDE ||
          file.size > COMPRESS_OVER_BYTES
        ) {
          storedBuf = await sharp(buf)
            .rotate()
            .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
            .jpeg({ quality: 85 })
            .toBuffer();
          converted = true;
        }
      } catch {
        throw new ApiError(
          isHeic ? 422 : 415,
          isHeic ? "HEIC_FAILED" : "UNSUPPORTED_TYPE",
          { name: file.name }
        );
      }

      const storedName = converted ? `receipt-${stamp}.jpg` : `receipt-${stamp}${ext || ".jpg"}`;
      // Runtime-configured volume path (UPLOAD_DIR) — not a bundled asset,
      // so Turbopack tracing should ignore it.
      const storedPath = path.join(/*turbopackIgnore: true*/ uploadDir, storedName);
      await fs.writeFile(storedPath, storedBuf);

      let originalPath: string | null = null;
      if (converted) {
        originalPath = path.join(
          /*turbopackIgnore: true*/ uploadDir,
          `receipt-${stamp}-original${ext || ""}`
        );
        await fs.writeFile(originalPath, buf);
      }

      const row = await prisma.receiptFile.create({
        data: {
          storedPath,
          originalPath,
          originalName: file.name,
          // mime of the STORED (web-viewable) image — used when serving
          mimeType: converted ? "image/jpeg" : mime,
          sizeBytes: file.size,
          status: "UPLOADED",
        },
      });
      out.push({
        id: row.id,
        url: `/api/uploads/${row.id}/file`,
        originalName: row.originalName,
        sizeBytes: row.sizeBytes,
      });
    }

    return Response.json({ files: out }, { status: 201 });
  });
}
