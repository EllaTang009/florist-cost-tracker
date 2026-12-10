import { prisma } from "@/lib/prisma";
import { handleRoute } from "@/lib/api";
import { needsConversion } from "@/lib/purchase-math";

// Prefill lookup for the purchase form: the remembered factor for
// (item, supplier, unit), falling back to the item's default factor.
export async function GET(request: Request) {
  return handleRoute(async () => {
    const params = new URL(request.url).searchParams;
    const itemId = Number(params.get("itemId"));
    const supplierId = Number(params.get("supplierId"));
    const unit = (params.get("unit") ?? "") as never;

    const item = await prisma.item.findUnique({ where: { id: itemId } });
    if (!item || !unit) return Response.json({ factor: null, source: null });

    if (!needsConversion(unit, item.baseUnit)) {
      return Response.json({ factor: 1, source: "base-unit" });
    }

    const remembered = await prisma.conversionFactor.findUnique({
      where: { itemId_supplierId_purchaseUnit: { itemId, supplierId, purchaseUnit: unit } },
    });
    if (remembered) {
      return Response.json({ factor: Number(remembered.factor), source: "supplier" });
    }

    if (item.defaultPurchaseUnit === unit && item.defaultConversionFactor) {
      return Response.json({
        factor: Number(item.defaultConversionFactor),
        source: "item-default",
      });
    }

    return Response.json({ factor: null, source: null });
  });
}
