import { getTranslations } from "next-intl/server";
import ProductsBrowser from "@/components/ProductsBrowser";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function ProductsPage() {
  const t = await getTranslations("products");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t("title")}</h1>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{t("subtitle")}</p>
      <ProductsBrowser baseCurrency={BASE_CURRENCY} />
    </div>
  );
}
