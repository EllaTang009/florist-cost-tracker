import { getTranslations } from "next-intl/server";
import ReportsBrowser from "@/components/ReportsBrowser";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function ReportsPage() {
  const t = await getTranslations("reports");

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        {t("title")}
      </h1>
      <p className="mt-1 text-sm text-zinc-500">{t("subtitle")}</p>
      <ReportsBrowser baseCurrency={BASE_CURRENCY} />
    </div>
  );
}
