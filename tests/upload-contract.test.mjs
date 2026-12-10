// Upload contract test — guards the client/api multipart mismatch that once
// shipped (apiFetch forced "Content-Type: application/json" on FormData
// bodies, so request.formData() always failed with a generic 400).
// Client side: the REAL apiFetch sends the SAME FormData the scan page builds.
// Server side: a local http server parses the body exactly like the route
// does (new Request(...).formData() + form.getAll(UPLOAD_FIELD)) using the
// SAME shared validation helpers from src/lib/upload.ts.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import sharp from "sharp";
import { apiFetch, ApiClientError } from "../src/lib/fetcher.ts";
import {
  UPLOAD_FIELD,
  MAX_UPLOAD_BYTES,
  COMPRESS_OVER_BYTES,
  effectiveMime,
  guessMime,
  isHeic,
  validateUploadFile,
} from "../src/lib/upload.ts";

let server;
let baseUrl;

test.before(async () => {
  // Mimics POST /api/uploads: parse multipart via Request.formData(),
  // read the shared field name, apply the shared validation.
  server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const parsed = new Request("http://test/api/uploads", {
      method: "POST",
      headers: { "content-type": req.headers["content-type"] ?? "" },
      body: raw,
    });
    const respond = (status, payload) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    };
    const form = await parsed.formData().catch(() => null);
    if (!form) {
      return respond(400, {
        error: { code: "VALIDATION", fields: { files: "multipart body could not be parsed" } },
      });
    }
    const files = form.getAll(UPLOAD_FIELD).filter((f) => f instanceof File);
    if (files.length === 0) {
      return respond(400, {
        error: {
          code: "NO_FILE",
          fields: { files: `no files under field "${UPLOAD_FIELD}"` },
        },
      });
    }
    for (const f of files) {
      const check = validateUploadFile({ name: f.name, type: f.type, size: f.size });
      if (!check.ok) {
        return respond(check.status, {
          error: { code: check.code, params: check.params, fields: { files: check.code } },
        });
      }
    }
    return respond(201, {
      files: files.map((f) => ({
        name: f.name,
        type: effectiveMime(f.name, f.type),
        size: f.size,
        field: UPLOAD_FIELD,
      })),
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/uploads`;
});

test.after(() => new Promise((resolve) => server.close(resolve)));

async function jpegBuffer(width = 3000, height = 2000) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      noise: { type: "gaussian", mean: 128, sigma: 40 },
    },
  })
    .jpeg({ quality: 100 })
    .toBuffer();
}

async function pngBuffer() {
  return sharp({ create: { width: 320, height: 640, channels: 4, background: "#ffffff" } })
    .png()
    .toBuffer();
}

test("client FormData reaches the server as multipart with the right field", async () => {
  const buf = await jpegBuffer();
  const form = new FormData();
  form.append(UPLOAD_FIELD, new File([buf], "receipt.jpg", { type: "image/jpeg" }));
  const res = await apiFetch(`${baseUrl}`, {
    method: "POST",
    body: form,
  });
  assert.equal(res.files.length, 1);
  assert.equal(res.files[0].field, UPLOAD_FIELD); // server saw the shared field name
  assert.equal(res.files[0].type, "image/jpeg");
  assert.ok(res.files[0].size > 0);
});

test("the JPEG a phone would send survives parsing at full size", async () => {
  const buf = await jpegBuffer();
  assert.ok(buf.length > COMPRESS_OVER_BYTES, "test image should exercise the compress branch");
  const form = new FormData();
  form.append(UPLOAD_FIELD, new File([buf], "photo.jpg", { type: "image/jpeg" }));
  const res = await apiFetch(`${baseUrl}`, { method: "POST", body: form });
  assert.equal(res.files[0].size, buf.length);
});

test("PNG with EMPTY file.type (no browser MIME) is accepted via extension", async () => {
  const buf = await pngBuffer();
  const form = new FormData();
  form.append(UPLOAD_FIELD, new File([buf], "screenshot.png")); // type = ""
  const res = await apiFetch(`${baseUrl}`, { method: "POST", body: form });
  assert.equal(res.files[0].type, "image/png");
});

test("HEIC named file with empty MIME is accepted (server converts)", () => {
  assert.equal(guessMime("IMG_0001.HEIC"), "image/heic");
  assert.equal(isHeic("IMG_0001.heic", ""), true);
  assert.equal(validateUploadFile({ name: "IMG_0001.heic", type: "", size: 1000 }).ok, true);
});

test("oversized file is rejected with FILE_TOO_LARGE before processing", async () => {
  const big = Buffer.alloc(MAX_UPLOAD_BYTES + 1, 1);
  const form = new FormData();
  form.append(UPLOAD_FIELD, new File([big], "huge.jpg", { type: "image/jpeg" }));
  await assert.rejects(
    () => apiFetch(`${baseUrl}`, { method: "POST", body: form }),
    (err) => err instanceof ApiClientError && err.code === "FILE_TOO_LARGE" && err.status === 413
  );
});

test("non-image file is rejected with UNSUPPORTED_TYPE", async () => {
  const form = new FormData();
  form.append(UPLOAD_FIELD, new File([Buffer.from("hello")], "notes.txt", { type: "text/plain" }));
  await assert.rejects(
    () => apiFetch(`${baseUrl}`, { method: "POST", body: form }),
    (err) => err instanceof ApiClientError && err.code === "UNSUPPORTED_TYPE" && err.status === 415
  );
});

test("wrong field name yields NO_FILE with the offending field listed", async () => {
  const form = new FormData();
  form.append("upload", new File([await pngBuffer()], "x.png", { type: "image/png" }));
  try {
    await apiFetch(`${baseUrl}`, { method: "POST", body: form });
    assert.fail("should have thrown");
  } catch (err) {
    assert.ok(err instanceof ApiClientError && err.code === "NO_FILE");
    assert.match(err.fields?.files ?? "", /no files under field/);
  }
});

test("a body that is not multipart fails with VALIDATION + field detail", async () => {
  await assert.rejects(
    () =>
      apiFetch(`${baseUrl}`, {
        method: "POST",
        body: JSON.stringify({ hello: 1 }),
        headers: { "Content-Type": "application/json" },
      }),
    (err) => err instanceof ApiClientError && err.code === "VALIDATION"
  );
});
