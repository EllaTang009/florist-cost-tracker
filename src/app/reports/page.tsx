import { getTranslations } from "next-intl/server";
import PageHeader from "@/components/PageHeader";
import ReportsBrowser from "@/components/ReportsBrowser";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function ReportsPage() {
  const t = await getTranslations("reports");

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <PageHeader subtitle={t("subtitle")} title={t("title")} />
      <ReportsBrowser baseCurrency={BASE_CURRENCY} />
    </div>
  );
}
