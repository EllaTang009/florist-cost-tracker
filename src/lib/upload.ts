// Shared upload contract between the scan-page client and POST /api/uploads.
// Import-free (no "@/..." aliases) so node --test can guard the contract.

export const UPLOAD_FIELD = "files"; // FormData field name the client must use
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB per image
export const MAX_UPLOAD_FILES = 10;
// Kept high on purpose: the AI needs to read small printed/handwritten
// receipt text — do not downscale below ~2000px on the long side.
export const MAX_STORED_SIDE = 2600;
export const COMPRESS_OVER_BYTES = 1.5 * 1024 * 1024;

export const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "", // some phones send HEIC with no MIME type — extension decides
];

export function guessMime(name: string): string {
  const ext = name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0];
  if (ext === ".heic" || ext === ".heif") return "image/heic";
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  return "application/octet-stream";
}

export function isHeic(name: string, mime: string): boolean {
  return (
    mime === "image/heic" ||
    mime === "image/heif" ||
    name.toLowerCase().endsWith(".heic") ||
    name.toLowerCase().endsWith(".heif")
  );
}

// The effective MIME type of an upload: browsers and multipart receivers
// sometimes send an empty type or a generic "application/octet-stream" —
// in both cases the file extension decides.
export function effectiveMime(name: string, type: string): string {
  if (type && type !== "application/octet-stream") return type;
  return guessMime(name);
}

export type UploadValidation =
  | { ok: true }
  | { ok: false; status: number; code: string; params?: Record<string, string> };

// Per-file rules the route applies (tested against real multipart uploads).
export function validateUploadFile(file: { name: string; type: string; size: number }): UploadValidation {
  if (file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, status: 413, code: "FILE_TOO_LARGE", params: { name: file.name, max: "10 MB" } };
  }
  const mime = effectiveMime(file.name, file.type);
  if (!ALLOWED_MIME_TYPES.includes(mime)) {
    return { ok: false, status: 415, code: "UNSUPPORTED_TYPE", params: { name: file.name } };
  }
  return { ok: true };
}
