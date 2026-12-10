import { getTranslations } from "next-intl/server";
import ItemForm from "@/components/ItemForm";

export default async function EditItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations("items");
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t("editTitle")}</h1>
      <ItemForm itemId={Number(id)} />
    </div>
  );
}
