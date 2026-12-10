import { getTranslations } from "next-intl/server";
import PurchaseOrderDetail from "@/components/PurchaseOrderDetail";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function PurchaseOrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations("purchases");
  return (
    <div>
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t("detailTitle")}</h1>
      <PurchaseOrderDetail orderId={Number(id)} baseCurrency={BASE_CURRENCY} />
    </div>
  );
}
