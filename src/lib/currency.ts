// Currency helpers — shared by client components and API routes.
export const CURRENCIES = ["USD", "CNY"] as const;
export type Currency = (typeof CURRENCIES)[number];

export function isCurrency(value: unknown): value is Currency {
  return CURRENCIES.includes(value as Currency);
}

// The shop's base currency (reports and stored *_Base columns are in it).
// Configurable via env; falls back to USD. Client bundles resolve this to
// the fallback — server pages pass the real value down as a prop.
export const BASE_CURRENCY: Currency = isCurrency(process.env.BASE_CURRENCY)
  ? (process.env.BASE_CURRENCY as Currency)
  : "USD";

// Locale-aware currency formatting (symbol comes from Intl, not hard-coded).
export function formatMoney(amount: number, currency: Currency, locale = "en"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);
}
