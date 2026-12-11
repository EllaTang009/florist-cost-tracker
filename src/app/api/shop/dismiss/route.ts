import { z } from "zod";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { dismissNewOnWebsite } from "@/lib/shopify";

// POST /api/shop/dismiss — hide a "New on website" entry until it is
// imported (a later import clears the dismissal).
const bodySchema = z.object({ shopifyId: z.string().min(1) });

export async function POST(request: Request) {
  return handleRoute(async () => {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    await dismissNewOnWebsite(prisma, parsed.data.shopifyId);
    return Response.json({ ok: true });
  });
}
