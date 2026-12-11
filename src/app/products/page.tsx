import { getTranslations } from "next-intl/server";
import PageHeader from "@/components/PageHeader";
import ProductsBrowser from "@/components/ProductsBrowser";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function ProductsPage() {
  const t = await getTranslations("products");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <PageHeader subtitle={t("subtitle")} title={t("title")} />
      <ProductsBrowser baseCurrency={BASE_CURRENCY} />
    </div>
  );
}
