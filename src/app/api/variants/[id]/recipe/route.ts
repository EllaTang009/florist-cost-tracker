import { z } from "zod";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { productLineInputSchema } from "@/lib/validation";
import { updateVariantRecipe } from "@/lib/product-service";

type Ctx = { params: Promise<{ id: string }> };

// PUT /api/variants/[id]/recipe — replace a variant's recipe
// (bill of materials). Lines: item + quantity in the item's base units.
export async function PUT(request: Request, ctx: Ctx) {
  return handleRoute(async () => {
    const { id } = await ctx.params;
    const parsed = z
      .object({ lines: z.array(productLineInputSchema).min(1) })
      .safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "VALIDATION");
    const variant = await updateVariantRecipe(Number(id), parsed.data.lines);
    return Response.json({ variant });
  });
}
