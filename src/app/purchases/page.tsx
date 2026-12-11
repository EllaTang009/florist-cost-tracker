import { getTranslations } from "next-intl/server";
import PageHeader from "@/components/PageHeader";
import PurchasesBrowser from "@/components/PurchasesBrowser";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function PurchasesPage() {
  const t = await getTranslations("purchases");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <PageHeader subtitle={t("subtitle")} title={t("title")} />
      <PurchasesBrowser baseCurrency={BASE_CURRENCY} />
    </div>
  );
}
