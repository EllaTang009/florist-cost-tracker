// CSV export: UTF-8 with BOM so Excel opens Chinese text correctly.
// Pure string building — also exercised by node --test.
export function csvEscape(value: string | number | null | undefined): string {
  const s = value == null ? "" : String(value);
  // quote when the value contains a separator, quote, newline or leading/trailing space
  if (/[",\r\n]|^\s|\s$/.test(s)) return `"${s.replaceAll('"', '""')}"`;
  return s;
}

export function toCSV(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [headers, ...rows].map((r) => r.map(csvEscape).join(","));
  // \uFEFF BOM tells Excel this is UTF-8 (Chinese names stay readable)
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

// Triggers a client-side download of the CSV content.
export function downloadCSV(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
