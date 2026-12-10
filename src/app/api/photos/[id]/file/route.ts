import fs from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };

// Serves a stored photo from the uploads volume.
export async function GET(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const row = await prisma.photo.findUnique({ where: { id: Number(id) } });
    if (!row) throw new ApiError(404, "NOT_FOUND");
    const data = await fs.readFile(row.storedPath).catch(() => null);
    if (!data) throw new ApiError(404, "NOT_FOUND");
    return new Response(new Uint8Array(data), {
      headers: { "Content-Type": row.mimeType, "Cache-Control": "private, max-age=86400" },
    });
  });
}
