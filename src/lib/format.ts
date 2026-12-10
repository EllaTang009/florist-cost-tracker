// Pick the display name for the current locale, falling back to the other
// language when one of the bilingual fields is missing.
export function displayName(
  locale: string,
  entry: { nameZh?: string | null; nameEn?: string | null }
): string {
  const preferZh = locale.startsWith("zh");
  const primary = preferZh ? entry.nameZh : entry.nameEn;
  const fallback = preferZh ? entry.nameEn : entry.nameZh;
  return (primary && primary.trim()) || (fallback && fallback.trim()) || "";
}

// Map an API error code to the message in the current language.
export function errorMessage(
  t: (key: string, params?: Record<string, string | number>) => string,
  code: string | undefined,
  params?: Record<string, string>
): string {
  if (!code) return t("errors.UNKNOWN");
  const key = `errors.${code}`;
  try {
    const text = t(key, params ?? {});
    // next-intl returns the key itself when a message is missing
    return text === key ? t("errors.UNKNOWN") : text;
  } catch {
    return t("errors.UNKNOWN");
  }
}
