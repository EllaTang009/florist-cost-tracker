// Resolve + GUARD the test database connection URL. Used by both the test
// bootstrap (tests/setup.mjs) and the pretest script (ensure-test-db.mjs).
//
// The tests MUST never touch the development database. The test database is
// TEST_DATABASE_URL if set, otherwise derived from DATABASE_URL by swapping
// the database name to "florist_test" (same server, same credentials).
// Either way the resolved database name MUST contain "test" — the runner
// refuses to start otherwise.
export function testDatabaseUrl() {
  let raw = process.env.TEST_DATABASE_URL;
  if (!raw) {
    const dev = process.env.DATABASE_URL;
    if (!dev) {
      throw new Error(
        "DATABASE_URL is not set — cannot derive the test database URL. " +
          "Set TEST_DATABASE_URL (e.g. postgresql://florist:florist@localhost:5432/florist_test)."
      );
    }
    const u = new URL(dev);
    u.pathname = "/florist_test";
    raw = u.toString();
  }
  const name = decodeURIComponent(new URL(raw).pathname.replace(/^\//, ""));
  if (!/test/i.test(name)) {
    throw new Error(
      `Refusing to run tests against database "${name}" — the database name must contain "test". ` +
        "Set TEST_DATABASE_URL to a dedicated test database (e.g. .../florist_test)."
    );
  }
  return { url: raw, name };
}
