import { getTranslations } from "next-intl/server";
import PurchasesBrowser from "@/components/PurchasesBrowser";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function PurchasesPage() {
  const t = await getTranslations("purchases");
  return (
    <div>
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t("title")}</h1>
      <p className="mt-1 text-sm text-zinc-500">{t("subtitle")}</p>
      <PurchasesBrowser baseCurrency={BASE_CURRENCY} />
    </div>
  );
}
