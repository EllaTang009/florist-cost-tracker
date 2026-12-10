import { getTranslations } from "next-intl/server";
import DashboardHome from "@/components/DashboardHome";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function Home() {
  const t = await getTranslations("home");

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        {t("dashTitle")}
      </h1>
      <p className="mt-1 text-sm text-zinc-500">{t("dashSubtitle")}</p>
      <DashboardHome baseCurrency={BASE_CURRENCY} />
    </div>
  );
}
