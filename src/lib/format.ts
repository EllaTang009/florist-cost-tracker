// Pick the display name for the current locale, falling back to the other
// language when one of the bilingual fields is missing. Never returns a
// blank when ANY name exists: items have nameZh/nameEn, suppliers have a
// single `name` (plus optional nameEn) — both shapes are handled.
export function displayName(
  locale: string,
  entry: { name?: string | null; nameZh?: string | null; nameEn?: string | null }
): string {
  const preferZh = locale.startsWith("zh");
  // `name` is the supplier's primary (Chinese) name; for items it is absent
  const zhName = (entry.nameZh && entry.nameZh.trim()) || (entry.name && entry.name.trim()) || null;
  const enName = (entry.nameEn && entry.nameEn.trim()) || null;
  const primary = preferZh ? zhName : enName;
  const fallback = preferZh ? enName : zhName;
  return primary || fallback || "";
}

// Does the text contain any CJK ideographs? Used for the "No Chinese name"
// badge on records whose primary name is only romanized.
export function hasZhText(s: string | null | undefined): boolean {
  return !!s && /[\u4e00-\u9fff]/.test(s);
}

// Locale date formatting. Date-only values ("2026-12-09", from @db.Date
// columns) are parsed as LOCAL calendar dates — never via `new Date(iso)`,
// which would shift the day for UTC-negative time zones.
export function formatDate(dateStr: string | null | undefined, locale: string): string {
  if (!dateStr) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!m) return dateStr;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Intl.DateTimeFormat(locale.startsWith("zh") ? "zh-CN" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(d);
}

// Full timestamps (createdAt etc.) are real instants — format them in the
// shop's local time zone, with date AND time.
export function formatDateTime(iso: string | null | undefined, locale: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale.startsWith("zh") ? "zh-CN" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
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
