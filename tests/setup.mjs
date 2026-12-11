// Shared test bootstrap — import this FIRST in every test that touches a
// database or the app's services. It:
//   1. loads .env (the ONLY place tests do so),
//   2. resolves + guards the TEST database (never the dev database — see
//      test-db-url.mjs; the process.env.DATABASE_URL of THIS process is
//      pointed at the test DB so the services' shared Prisma client binds
//      to it too),
//   3. registers the "@/..." alias hook for node --test,
//   4. exports one shared Prisma client for the test database.
// The database itself is created, migrated and truncated by the pretest
// script (tests/ensure-test-db.mjs, wired into `npm test`).
import { PrismaClient } from "@prisma/client";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { existsSync, statSync } from "node:fs";
import { resolve, join } from "node:path";
import { testDatabaseUrl } from "./db-url.mjs";

try {
  process.loadEnvFile();
} catch {
  // no .env — fall back to the ambient environment
}

export const TEST_DB = testDatabaseUrl();
// every later import (services, their @/lib/prisma singleton) sees the test DB
process.env.DATABASE_URL = TEST_DB.url;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      const base = resolve("src", specifier.slice(2));
      for (const cand of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
        try {
          if (existsSync(cand) && statSync(cand).isFile())
            return next(pathToFileURL(cand).href, context);
        } catch {
          // fall through
        }
      }
    }
    return next(specifier, context);
  },
});

export const prisma = new PrismaClient();
