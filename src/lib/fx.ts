// Month-start exchange rates: the official reference rate of the FIRST day
// of the purchase month, cached per currency + month in the exchange_rates
// table. All orders in the same month share one rate; the rate API is
// called at most once per currency per month. Server-side only.
//
// Source: Frankfurter (https://api.frankfurter.app) — free, keyless, built
// on European Central Bank reference rates; supports CNY. The ECB publishes
// on business days only, so asking for a weekend/holiday 1st returns the
// most recent earlier publication (its `date` field says which day).
import { BASE_CURRENCY, isCurrency, type Currency } from "./currency.ts";
import type { PrismaClient } from "@prisma/client";

export const FX_SOURCE_AUTO = "auto";
export const FX_SOURCE_MANUAL = "manual";
export const FX_SOURCE_SEED = "seed";

export type RateWarning = "OFFLINE_FALLBACK" | "UNAVAILABLE";

export type RateInfo = {
  // null = no rate could be determined — the owner must enter one by hand
  rate: number | null;
  // publication date of the rate (YYYY-MM-DD), null for manual/unavailable
  rateDate: string | null;
  source: string; // auto | seed | manual
  warning: RateWarning | null;
};

export type FetchJson = (url: string) => Promise<unknown>;

// "2026-12-08" → "2026-12"
export function monthKeyOf(dateStr: string): string {
  return dateStr.slice(0, 7);
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

async function defaultFetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`FX HTTP ${res.status}`);
  return res.json();
}

// Ask Frankfurter for the reference rate on the month's first day.
// Returns null when the response carries no usable rate for the currency.
async function fetchMonthStartRate(
  currency: string,
  month: string,
  fetchJson: FetchJson
): Promise<{ rate: number; rateDate: string } | null> {
  const url = `https://api.frankfurter.app/${month}-01?from=USD&to=${encodeURIComponent(currency)}`;
  const json = (await fetchJson(url)) as {
    date?: string;
    rates?: Record<string, number>;
  } | null;
  const perUsd = json?.rates?.[currency];
  // Frankfurter answers "1 USD = perUsd CNY"; our rate is the inverse
  // ("1 CNY = ? USD", schema comment on exchangeRateToBase).
  if (
    typeof json?.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(json.date) &&
    typeof perUsd === "number" &&
    perUsd > 0
  ) {
    return { rate: 1 / perUsd, rateDate: json.date };
  }
  return null;
}

// Resolve the rate for a currency + purchase month ("YYYY-MM").
// 1. base-currency orders: always 1, no lookup, no cache rows
// 2. cache hit: return the stored rate (source auto or seed)
// 3. cache miss: fetch from Frankfurter, store as source "auto"
// 4. fetch failed / unusable: fall back to the most recent cached rate for
//    the currency (warning OFFLINE_FALLBACK), or report UNAVAILABLE —
//    never throws, so saving is never blocked.
export async function getMonthStartRate(
  prisma: PrismaClient,
  currency: string,
  month: string,
  fetchJson: FetchJson = defaultFetchJson
): Promise<RateInfo> {
  const cur: Currency = isCurrency(currency) ? currency : "USD";
  if (cur === BASE_CURRENCY) {
    return { rate: 1, rateDate: `${month}-01`, source: FX_SOURCE_AUTO, warning: null };
  }

  const cached = await prisma.exchangeRate.findUnique({
    where: { currency_month: { currency: cur, month } },
  });
  if (cached) {
    return { rate: Number(cached.rate), rateDate: isoDate(cached.rateDate), source: cached.source, warning: null };
  }

  try {
    const fetched = await fetchMonthStartRate(cur, month, fetchJson);
    if (fetched) {
      const row = await prisma.exchangeRate.upsert({
        where: { currency_month: { currency: cur, month } },
        update: {
          rate: fetched.rate.toFixed(6),
          rateDate: new Date(`${fetched.rateDate}T12:00:00Z`),
          source: FX_SOURCE_AUTO,
        },
        create: {
          currency: cur,
          month,
          rate: fetched.rate.toFixed(6),
          rateDate: new Date(`${fetched.rateDate}T12:00:00Z`),
          source: FX_SOURCE_AUTO,
        },
      });
      return { rate: Number(row.rate), rateDate: isoDate(row.rateDate), source: row.source, warning: null };
    }
  } catch {
    // network/API failure → fall through to the cached fallback
  }

  const last = await prisma.exchangeRate.findFirst({
    where: { currency: cur },
    orderBy: [{ month: "desc" }],
  });
  if (last) {
    return {
      rate: Number(last.rate),
      rateDate: isoDate(last.rateDate),
      source: last.source,
      warning: "OFFLINE_FALLBACK",
    };
  }
  return { rate: null, rateDate: null, source: FX_SOURCE_MANUAL, warning: "UNAVAILABLE" };
}
