import Link from "next/link";
import { getTranslations } from "next-intl/server";
import LocaleSwitcher from "@/components/LocaleSwitcher";

export default async function Header() {
  const t = await getTranslations("nav");
  const tc = await getTranslations("common");

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mx-auto flex h-14 max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 md:flex-nowrap">
        <Link
          href="/"
          className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-50"
        >
          <span aria-hidden>&#x1F339;</span>
          {tc("appName")}
        </Link>
        <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-zinc-600 dark:text-zinc-400">
          <Link className="hover:text-zinc-950 dark:hover:text-zinc-100" href="/purchases">
            {t("purchases")}
          </Link>
          <Link className="hover:text-zinc-950 dark:hover:text-zinc-100" href="/products">
            {t("products")}
          </Link>
          <Link className="hover:text-zinc-950 dark:hover:text-zinc-100" href="/sales">
            {t("sales")}
          </Link>
          <Link className="hover:text-zinc-950 dark:hover:text-zinc-100" href="/stock">
            {t("stock")}
          </Link>
          <Link className="hover:text-zinc-950 dark:hover:text-zinc-100" href="/items">
            {t("items")}
          </Link>
          <Link className="hover:text-zinc-950 dark:hover:text-zinc-100" href="/suppliers">
            {t("suppliers")}
          </Link>
          <Link className="hover:text-zinc-950 dark:hover:text-zinc-100" href="/reports">
            {t("reports")}
          </Link>
        </nav>
        <div className="ml-auto">
          <LocaleSwitcher />
        </div>
      </div>
    </header>
  );
}
