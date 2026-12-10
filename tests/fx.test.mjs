// Month-start exchange-rate service (src/lib/fx.ts):
//  - month-start selection incl. a weekend/holiday 1st (Frankfurter returns
//    the most recent earlier publication date)
//  - cache reuse (at most one API call per currency + month)
//  - offline fallback to the last cached rate, never blocking
//  - unavailable: rate null, owner enters one by hand
// The HTTP call is mocked; DB-backed cases use real cache rows in test-only
// months (2049-*) so they never collide with seed or user data.
import test from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

try {
  process.loadEnvFile();
} catch {
  // fall back to ambient env
}

const { getMonthStartRate, monthKeyOf } = await import("../src/lib/fx.ts");
const prisma = new PrismaClient();

const RATE_DATE = "2048-12-31"; // Friday before the weekend 1st of 2049-01

function stubDb(rows) {
  const state = { upserts: [] };
  return {
    state,
    exchangeRate: {
      findUnique: async ({ where }) =>
        rows.find((r) => r.currency === where.currency_month.currency && r.month === where.currency_month.month) ?? null,
      upsert: async ({ where, update, create }) => {
        state.upserts.push(create);
        let row = rows.find(
          (r) => r.currency === where.currency_month.currency && r.month === where.currency_month.month
        );
        if (!row) {
          row = { ...create, rateDate: new Date(`${create.rateDate ?? ""}`) };
          rows.push(row);
        } else {
          Object.assign(row, update);
        }
        return row;
      },
      findFirst: async ({ where }) =>
        rows
          .filter((r) => r.currency === where.currency)
          .sort((a, b) => (a.month < b.month ? 1 : -1))[0] ?? null,
    },
  };
}

test("monthKeyOf slices the purchase month", () => {
  assert.equal(monthKeyOf("2026-12-08"), "2026-12");
  assert.equal(monthKeyOf("2026-12"), "2026-12");
});

test("month-start rate: fetches the 1st, keeps the earlier publication date (weekend 1st)", async () => {
  const db = stubDb([]);
  let calls = 0;
  const fetchJson = async (url) => {
    calls++;
    assert.ok(url.includes("/2049-01-01?"), `should query the month's first day: ${url}`);
    // Jan 1 2049 falls on a weekend/holiday: ECB's latest publication is used
    return { base: "USD", date: RATE_DATE, rates: { CNY: 7.05 } };
  };
  const info = await getMonthStartRate(db, "CNY", "2049-01", fetchJson);
  assert.equal(calls, 1);
  assert.equal(info.source, "auto");
  assert.equal(info.warning, null);
  assert.equal(info.rateDate, RATE_DATE);
  // Frankfurter answers 1 USD = 7.05 CNY; we store the inverse: 1 CNY = ? USD
  // (cached at 6 decimals, like the Decimal(12,6) column)
  assert.ok(Math.abs(info.rate - 1 / 7.05) < 1e-6);
});

test("cache reuse: second call for the same month does not hit the API", async () => {
  const db = stubDb([]);
  let calls = 0;
  const fetchJson = async () => {
    calls++;
    return { date: RATE_DATE, rates: { CNY: 7.05 } };
  };
  const a = await getMonthStartRate(db, "CNY", "2049-02", fetchJson);
  const b = await getMonthStartRate(db, "CNY", "2049-02", fetchJson);
  assert.equal(calls, 1); // one API call per currency + month
  assert.equal(a.rate, b.rate);
  assert.equal(b.rateDate, a.rateDate);
  // a different month fetches again
  await getMonthStartRate(db, "CNY", "2049-03", fetchJson);
  assert.equal(calls, 2);
});

test("cached row wins (seeded or fetched) and its source is kept", async () => {
  const db = stubDb([
    { currency: "CNY", month: "2049-04", rate: "0.140500", rateDate: new Date("2049-03-31T12:00:00Z"), source: "seed" },
  ]);
  const info = await getMonthStartRate(db, "CNY", "2049-04", async () => {
    throw new Error("must not be called");
  });
  assert.equal(info.rate, 0.1405);
  assert.equal(info.rateDate, "2049-03-31");
  assert.equal(info.source, "seed");
  assert.equal(info.warning, null);
});

test("USD (base currency) is always rate 1, no lookup, no API call", async () => {
  const db = stubDb([]);
  const info = await getMonthStartRate(db, "USD", "2049-01", async () => {
    throw new Error("must not be called");
  });
  assert.equal(info.rate, 1);
  assert.equal(info.warning, null);
  assert.deepEqual(db.state.upserts, []);
});

test("offline: falls back to the most recent cached rate with a warning", async () => {
  const db = stubDb([
    { currency: "CNY", month: "2048-11", rate: "0.139800", rateDate: new Date("2048-10-29T12:00:00Z"), source: "auto" },
  ]);
  const info = await getMonthStartRate(db, "CNY", "2049-05", async () => {
    throw new Error("network down");
  });
  assert.equal(info.rate, 0.1398);
  assert.equal(info.rateDate, "2048-10-29");
  assert.equal(info.warning, "OFFLINE_FALLBACK"); // UI asks the owner to double-check
});

test("offline with no cache at all: rate null, warning, never throws", async () => {
  const db = stubDb([]);
  const info = await getMonthStartRate(db, "CNY", "2049-06", async () => {
    throw new Error("network down");
  });
  assert.equal(info.rate, null);
  assert.equal(info.warning, "UNAVAILABLE");
});

test("real database: fetched rate is cached and reused across calls", async () => {
  try {
    const a = await getMonthStartRate(prisma, "CNY", "2049-07", async () => ({
      date: RATE_DATE,
      rates: { CNY: 7.1 },
    }));
    assert.equal(a.source, "auto");
    assert.equal(a.rateDate, RATE_DATE);
    const row = await prisma.exchangeRate.findUnique({
      where: { currency_month: { currency: "CNY", month: "2049-07" } },
    });
    assert.ok(row);
    assert.equal(row.source, "auto");
    assert.ok(Math.abs(Number(row.rate) - 1 / 7.1) < 1e-6);
    // second call comes from the cache (fetcher would throw otherwise)
    const b = await getMonthStartRate(prisma, "CNY", "2049-07", async () => {
      throw new Error("must not be called");
    });
    assert.equal(b.rate, a.rate);
    assert.equal(b.warning, null);
  } finally {
    await prisma.exchangeRate.deleteMany({
      where: { currency: "CNY", month: { in: ["2049-01", "2049-02", "2049-03", "2049-07"] } },
    });
    await prisma.$disconnect();
  }
});
