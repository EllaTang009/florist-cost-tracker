import { getTranslations } from "next-intl/server";
import PageHeader from "@/components/PageHeader";
import SuppliersBrowser from "@/components/SuppliersBrowser";

export default async function SuppliersPage() {
  const t = await getTranslations("suppliers");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <PageHeader subtitle={t("subtitle")} title={t("title")} />
      <SuppliersBrowser />
    </div>
  );
}
