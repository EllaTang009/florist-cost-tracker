import { getTranslations } from "next-intl/server";
import PageHeader from "@/components/PageHeader";
import StockBrowser from "@/components/StockBrowser";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function StockPage() {
  const t = await getTranslations("stock");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <PageHeader subtitle={t("subtitle")} title={t("title")} />
      <StockBrowser baseCurrency={BASE_CURRENCY} />
    </div>
  );
}
