import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute } from "@/lib/api";
import {
  UPLOAD_FIELD,
  MAX_UPLOAD_FILES,
  MAX_STORED_SIDE,
  COMPRESS_OVER_BYTES,
  effectiveMime,
  isHeic,
  validateUploadFile,
} from "@/lib/upload";

// Receipt photo/screenshot upload (scan flow, step 1).
// - Max 10 MB per image; JPG/PNG/WebP/HEIC (iPhone).
// - HEIC is converted to JPEG server-side (browsers cannot display HEIC);
//   oversized photos are resized so the AI payload stays small.
// - Nothing is analyzed or saved into the books here — files land as
//   ReceiptFile rows with status UPLOADED and are linked to an order only
//   after the owner confirms the review.

export async function POST(request: Request) {
  return handleRoute(async () => {
    const form = await request.formData().catch(() => null);
    if (!form) {
      // Useful diagnostics: this failed BEFORE any rule — body was not a
      // parseable multipart payload (e.g. wrong content-type header).
      console.error("[uploads] multipart body could not be parsed", {
        contentType: request.headers.get("content-type"),
        contentLength: request.headers.get("content-length"),
      });
      throw new ApiError(400, "VALIDATION", undefined, {
        files: "multipart body could not be parsed (wrong content-type or malformed form data)",
      });
    }

    const files = form.getAll(UPLOAD_FIELD).filter((f): f is File => f instanceof File);
    if (files.length === 0) {
      console.error("[uploads] no file in FormData field", {
        field: UPLOAD_FIELD,
        presentFields: [...form.keys()],
      });
      throw new ApiError(400, "NO_FILE", undefined, {
        [UPLOAD_FIELD]: `no files under field "${UPLOAD_FIELD}"`,
      });
    }
    if (files.length > MAX_UPLOAD_FILES) {
      throw new ApiError(400, "TOO_MANY_FILES", undefined, {
        [UPLOAD_FIELD]: `more than ${MAX_UPLOAD_FILES} files`,
      });
    }

    const uploadDir = process.env.UPLOAD_DIR ?? "./uploads";
    await fs.mkdir(uploadDir, { recursive: true });

    const out = [];
    for (const file of files) {
      const check = validateUploadFile({
        name: file.name,
        type: file.type,
        size: file.size,
      });
      if (!check.ok) {
        throw new ApiError(check.status, check.code, check.params, {
          [UPLOAD_FIELD]: check.code,
        });
      }

      const mime = effectiveMime(file.name, file.type);
      const ext = file.name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
      const heic = isHeic(file.name, mime);

      const buf = Buffer.from(await file.arrayBuffer());
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      // storedPath is always a web-viewable image (JPEG/PNG/WebP); HEIC and
      // oversized photos are converted/resized, the original kept for audit.
      let storedBuf: Buffer = buf;
      let converted = false;
      try {
        const meta = await sharp(buf).metadata();
        if (heic) {
          storedBuf = await sharp(buf).rotate().jpeg({ quality: 85 }).toBuffer();
          converted = true;
        } else if (
          (meta.width ?? 0) > MAX_STORED_SIDE ||
          (meta.height ?? 0) > MAX_STORED_SIDE ||
          file.size > COMPRESS_OVER_BYTES
        ) {
          storedBuf = await sharp(buf)
            .rotate()
            .resize({ width: MAX_STORED_SIDE, height: MAX_STORED_SIDE, fit: "inside", withoutEnlargement: true })
            .jpeg({ quality: 85 })
            .toBuffer();
          converted = true;
        }
      } catch {
        throw new ApiError(
          heic ? 422 : 415,
          heic ? "HEIC_FAILED" : "UNSUPPORTED_TYPE",
          { name: file.name },
          { [UPLOAD_FIELD]: "unreadable image data" }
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
