// Pretest bootstrap (npm test runs this first): make sure the dedicated
// TEST database exists, is fully migrated, and is EMPTY — a clean slate for
// every run. It never touches the development database:
//   1. resolve + guard the test URL (name must contain "test"),
//   2. CREATE DATABASE "florist_test" on the same server if missing
//      (connects to the server's maintenance database for this),
//   3. `prisma migrate deploy` with DATABASE_URL pointed at the test DB,
//   4. TRUNCATE all data tables (restart identity, cascade) so a failed
//      earlier run can never leak rows into the next one.
import { PrismaClient } from "@prisma/client";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { testDatabaseUrl } from "./db-url.mjs";

try {
  process.loadEnvFile();
} catch {
  // fall back to ambient env
}

const { url, name } = testDatabaseUrl();

// 1. create the database if it does not exist (via the maintenance DB)
const adminUrl = new URL(url);
adminUrl.pathname = "/postgres";
const admin = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });
const exists = await admin.$queryRaw`
  SELECT 1 FROM pg_database WHERE datname = ${name}`;
if (exists.length === 0) {
  // identifier is a controlled, guarded name — quote it for CREATE DATABASE
  await admin.$executeRawUnsafe(`CREATE DATABASE "${name.replace(/"/g, "")}"`);
  console.log(`[test-db] created database "${name}"`);
} else {
  console.log(`[test-db] database "${name}" already exists`);
}
await admin.$disconnect();

// 2. apply every migration to the test database
const prismaCli = join("node_modules", "prisma", "build", "index.js");
if (!existsSync(prismaCli)) {
  console.error(`[test-db] prisma CLI not found at ${prismaCli} — run npm install first`);
  process.exit(1);
}
const res = spawnSync(
  process.execPath,
  [prismaCli, "migrate", "deploy"],
  { env: { ...process.env, DATABASE_URL: url }, stdio: "inherit" }
);
if (res.status !== 0) {
  console.error("[test-db] migrate deploy failed for the test database");
  process.exit(res.status ?? 1);
}

// 3. empty slate: wipe all data rows (migrations/history are kept)
const db = new PrismaClient({ datasources: { db: { url } } });
const tables = await db.$queryRaw`
  SELECT tablename FROM pg_tables
  WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  ORDER BY tablename`;
if (tables.length > 0) {
  const list = tables.map((t) => `"${t.tablename}"`).join(", ");
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}
await db.$disconnect();
console.log(`[test-db] "${name}" is ready and empty (truncated ${tables.length} tables)`);
