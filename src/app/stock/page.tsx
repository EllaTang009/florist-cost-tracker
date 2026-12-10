import { getTranslations } from "next-intl/server";
import StockBrowser from "@/components/StockBrowser";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function StockPage() {
  const t = await getTranslations("stock");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t("title")}</h1>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{t("subtitle")}</p>
      <StockBrowser baseCurrency={BASE_CURRENCY} />
    </div>
  );
}
