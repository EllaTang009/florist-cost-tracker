"use server";

import { cookies } from "next/headers";
import { LOCALE_COOKIE, isAppLocale } from "@/i18n/request";

// Persists the chosen language; the root layout reads it on every request.
export async function setLocale(locale: string) {
  if (!isAppLocale(locale)) return;
  const store = await cookies();
  store.set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
}
