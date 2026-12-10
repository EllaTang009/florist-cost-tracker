import { getTranslations } from "next-intl/server";

export default async function PurchasesPage() {
  const t = await getTranslations("purchases");
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t("title")}</h1>
      <p className="mt-4 rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-10 text-center text-zinc-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400">
        {t("comingSoon")}
      </p>
    </div>
  );
}
