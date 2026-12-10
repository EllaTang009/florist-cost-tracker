"use client";

// Thin fetch wrapper for the app's own API layer.
// On non-2xx the server responds { error: { code, params? } } — surfaced as
// ApiClientError.code so the UI can translate it.
export class ApiClientError extends Error {
  constructor(
    public code: string,
    public status: number,
    public params?: Record<string, string>
  ) {
    super(code);
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (data as { error?: { code?: string; params?: Record<string, string> } })
      ?.error;
    throw new ApiClientError(err?.code ?? "UNKNOWN", res.status, err?.params);
  }
  return data as T;
}
