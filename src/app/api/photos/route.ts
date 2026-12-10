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

// Generic image upload for products and stocktakes — same pipeline as
// receipt files (HEIC → JPEG, oversized resized, originals kept for audit).
export async function POST(request: Request) {
  return handleRoute(async () => {
    const form = await request.formData().catch(() => null);
    if (!form) throw new ApiError(400, "VALIDATION");

    const files = form.getAll(UPLOAD_FIELD).filter((f): f is File => f instanceof File);
    if (files.length === 0) {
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
      const check = validateUploadFile({ name: file.name, type: file.type, size: file.size });
      if (!check.ok) {
        throw new ApiError(check.status, check.code, check.params, { [UPLOAD_FIELD]: check.code });
      }

      const mime = effectiveMime(file.name, file.type);
      const ext = file.name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
      const heic = isHeic(file.name, mime);

      const buf = Buffer.from(await file.arrayBuffer());
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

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
        throw new ApiError(heic ? 422 : 415, heic ? "HEIC_FAILED" : "UNSUPPORTED_TYPE", {
          name: file.name,
        });
      }

      const storedName = converted ? `photo-${stamp}.jpg` : `photo-${stamp}${ext || ".jpg"}`;
      const storedPath = path.join(/*turbopackIgnore: true*/ uploadDir, storedName);
      await fs.writeFile(storedPath, storedBuf);

      let originalPath: string | null = null;
      if (converted) {
        originalPath = path.join(/*turbopackIgnore: true*/ uploadDir, `photo-${stamp}-original${ext || ""}`);
        await fs.writeFile(originalPath, buf);
      }

      const row = await prisma.photo.create({
        data: {
          storedPath,
          originalPath,
          originalName: file.name,
          mimeType: converted ? "image/jpeg" : mime,
          sizeBytes: file.size,
        },
      });
      out.push({
        id: row.id,
        url: `/api/photos/${row.id}/file`,
        originalName: row.originalName,
        sizeBytes: row.sizeBytes,
      });
    }

    return Response.json({ files: out }, { status: 201 });
  });
}
