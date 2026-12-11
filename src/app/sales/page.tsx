import { getTranslations } from "next-intl/server";
import PageHeader from "@/components/PageHeader";
import SalesBrowser from "@/components/SalesBrowser";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function SalesPage() {
  const t = await getTranslations("sales");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <PageHeader subtitle={t("subtitle")} title={t("title")} />
      <SalesBrowser baseCurrency={BASE_CURRENCY} />
    </div>
  );
}
