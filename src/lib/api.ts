import { Prisma } from "@prisma/client";

// API routes throw ApiError to short-circuit with a machine-readable code;
// the UI maps the code to a message in the current language.
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public params?: Record<string, string>
  ) {
    super(code);
  }
}

export function jsonError(
  status: number,
  code: string,
  params?: Record<string, string>
): Response {
  return Response.json({ error: { code, params } }, { status });
}

export async function handleRoute(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiError) {
      return jsonError(err.status, err.code, err.params);
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === "P2002") return jsonError(409, "DUPLICATE");
      if (err.code === "P2025") return jsonError(404, "NOT_FOUND");
      if (err.code === "P2003") return jsonError(409, "REFERENCED");
    }
    console.error("[api]", err);
    return jsonError(500, "UNKNOWN");
  }
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, "VALIDATION");
  }
}
