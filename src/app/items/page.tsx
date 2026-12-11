import { getTranslations } from "next-intl/server";
import PageHeader from "@/components/PageHeader";
import ItemsBrowser from "@/components/ItemsBrowser";

export default async function ItemsPage() {
  const t = await getTranslations("items");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <PageHeader subtitle={t("subtitle")} title={t("title")} />
      <ItemsBrowser />
    </div>
  );
}
