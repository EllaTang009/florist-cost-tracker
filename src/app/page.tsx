import { getTranslations } from "next-intl/server";
import Link from "next/link";

export default async function Home() {
  const t = await getTranslations("home");

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <div className="rounded-2xl border border-zinc-200 bg-white px-8 py-12 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
        <span aria-hidden className="text-5xl">
          &#x1F339;
        </span>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          {t("title")}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-lg text-zinc-600 dark:text-zinc-400">
          {t("subtitle")}
        </p>
        <div className="mx-auto mt-6 flex max-w-xl flex-col justify-center gap-3 sm:flex-row">
          <Link
            href="/purchases/scan"
            className="rounded-full bg-zinc-900 px-5 py-2.5 font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            {t("goScan")}
          </Link>
          <Link
            href="/purchases"
            className="rounded-full border border-zinc-300 px-5 py-2.5 font-medium text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {t("goPurchases")}
          </Link>
          <Link
            href="/items"
            className="rounded-full border border-zinc-300 px-5 py-2.5 font-medium text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {t("goItems")}
          </Link>
          <Link
            href="/suppliers"
            className="rounded-full border border-zinc-300 px-5 py-2.5 font-medium text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {t("goSuppliers")}
          </Link>
        </div>
        <p className="mt-8 text-sm text-zinc-500 dark:text-zinc-400">{t("phaseStatus")}</p>
      </div>
    </div>
  );
}
