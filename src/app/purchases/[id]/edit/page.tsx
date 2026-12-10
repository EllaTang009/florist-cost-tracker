import { getTranslations } from "next-intl/server";
import PurchaseOrderForm from "@/components/PurchaseOrderForm";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function EditPurchasePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations("purchases");
  return (
    <div>
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t("editTitle")}</h1>
      <PurchaseOrderForm baseCurrency={BASE_CURRENCY} orderId={Number(id)} />
    </div>
  );
}
