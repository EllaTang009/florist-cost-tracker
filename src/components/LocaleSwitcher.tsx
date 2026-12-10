"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setLocale } from "@/actions/locale";

const OPTIONS = [
  { value: "en", label: "EN" },
  { value: "zh-CN", label: "中文" },
] as const;

export default function LocaleSwitcher() {
  const locale = useLocale();
  const t = useTranslations("language");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [, startTransition] = useTransition();

  function switchTo(next: string) {
    if (next === locale || pending) return;
    setPending(true);
    startTransition(async () => {
      await setLocale(next);
      router.refresh();
      setPending(false);
    });
  }

  return (
    <div
      role="group"
      aria-label={t("label")}
      className="flex overflow-hidden rounded-full border border-zinc-300 text-sm dark:border-zinc-700"
    >
      {OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          disabled={pending}
          onClick={() => switchTo(opt.value)}
          className={
            opt.value === locale
              ? "bg-zinc-900 px-3 py-1 font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
              : "px-3 py-1 text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          }
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
