"use client";

// Thin fetch wrapper for the app's own API layer.
// On non-2xx the server responds { error: { code, params?, fields? } } —
// surfaced as ApiClientError.code so the UI can translate it.
// (Explicit field declarations — node --test strips types only and cannot
// handle TypeScript parameter properties.)
export class ApiClientError extends Error {
  code: string;
  status: number;
  params?: Record<string, string>;
  fields?: Record<string, string>;

  constructor(
    code: string,
    status: number,
    params?: Record<string, string>,
    fields?: Record<string, string>
  ) {
    super(code);
    this.code = code;
    this.status = status;
    this.params = params;
    this.fields = fields;
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  // FormData bodies MUST keep the browser-generated multipart header
  // (it carries the boundary). Only JSON bodies get an explicit content type.
  const isFormData = init?.body instanceof FormData;
  const jsonHeaders =
    init?.body && !isFormData ? { "Content-Type": "application/json" } : undefined;
  const res = await fetch(url, {
    ...init,
    headers: init?.headers ?? jsonHeaders,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (
      data as {
        error?: {
          code?: string;
          params?: Record<string, string>;
          fields?: Record<string, string>;
        };
      }
    )?.error;
    throw new ApiClientError(err?.code ?? "UNKNOWN", res.status, err?.params, err?.fields);
  }
  return data as T;
}
