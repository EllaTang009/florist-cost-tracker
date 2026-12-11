import { getTranslations } from "next-intl/server";
import PageHeader from "@/components/PageHeader";
import SubcategoriesBrowser from "@/components/SubcategoriesBrowser";

export default async function SubcategoriesPage() {
  const t = await getTranslations("subcategories");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <PageHeader subtitle={t("subtitle")} title={t("title")} />
      <SubcategoriesBrowser />
    </div>
  );
}
