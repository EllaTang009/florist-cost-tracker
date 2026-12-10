import { z } from "zod";
import { ApiError, handleRoute, readJson } from "@/lib/api";
import { purchaseOrderInputSchema } from "@/lib/validation";
import { createPurchaseOrder } from "@/lib/purchase-service";

// Scan flow, final step: confirm the reviewed draft. Saves through the SAME
// service as manual entry (same validation, decimal math, factor memory),
// with source forced to AI, and links the receipt files — all in one
// transaction. Nothing is booked before this call.
const confirmSchema = z.object({
  order: purchaseOrderInputSchema,
  receiptFileIds: z.array(z.coerce.number().int().positive()).default([]),
});

export async function POST(request: Request) {
  return handleRoute(async () => {
    const body = confirmSchema.safeParse(await readJson(request));
    if (!body.success) throw new ApiError(400, "VALIDATION");
    const order = await createPurchaseOrder(
      { ...body.data.order, source: "AI" },
      body.data.receiptFileIds
    );
    return Response.json({ order: { id: order.id } }, { status: 201 });
  });
}
