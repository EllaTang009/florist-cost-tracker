// Guard: every Prisma model must be documented in docs/ERD.md.
// (The commented-out "Shipment" future design is not a model and is
// correctly ignored — the regex only matches uncommented `model X` lines.)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const schema = readFileSync(join(root, "prisma/schema.prisma"), "utf8");
const erd = readFileSync(join(root, "docs/ERD.md"), "utf8");

test("docs/ERD.md documents every model in prisma/schema.prisma", () => {
  const models = [...schema.matchAll(/^model\s+(\w+)/gm)].map((m) => m[1]);
  assert.ok(models.length >= 19, `expected at least 19 models, found ${models.length}`);
  const missing = models.filter((m) => !new RegExp(`\\b${m}\\b`).test(erd));
  assert.deepEqual(missing, [], "models missing from docs/ERD.md");
});
