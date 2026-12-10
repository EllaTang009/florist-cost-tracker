import fs from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { ApiError, handleRoute } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };

// Serves the stored (web-viewable) receipt image.
export async function GET(_request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const row = await prisma.receiptFile.findUnique({ where: { id: Number(id) } });
    if (!row) throw new ApiError(404, "NOT_FOUND");
    const data = await fs.readFile(row.storedPath).catch(() => {
      throw new ApiError(404, "NOT_FOUND");
    });
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": row.mimeType,
        "Cache-Control": "private, max-age=86400",
      },
    });
  });
}
