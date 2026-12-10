import { getTranslations } from "next-intl/server";
import ItemForm from "@/components/ItemForm";

export default async function NewItemPage() {
  const t = await getTranslations("items");
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t("createTitle")}</h1>
      <ItemForm />
    </div>
  );
}
