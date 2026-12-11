"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { errorMessage } from "@/lib/format";
import type { SubcategoryDTO } from "@/lib/types";

const input =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const label = "block text-xs font-medium text-zinc-600 dark:text-zinc-400";

export default function SubcategoriesBrowser() {
  const t = useTranslations("subcategories");
  const ti = useTranslations("items");
  const tc = useTranslations("common");
  const te = useTranslations();

  const [rows, setRows] = useState<SubcategoryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ nameZh: "", nameEn: "" });

  useEffect(() => {
    apiFetch<{ subcategories: SubcategoryDTO[] }>("/api/subcategories")
      .then((data) => setRows(data.subcategories))
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => setLoading(false));
  }, [te, reloadKey]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await apiFetch("/api/subcategories", {
        method: "POST",
        body: JSON.stringify({ nameZh: form.nameZh, nameEn: form.nameEn || null }),
      });
      setForm({ nameZh: "", nameEn: "" });
      setFeedback(t("created"));
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white lg:overflow-visible dark:border-zinc-800 dark:bg-zinc-950">
        <table className="w-full text-left text-sm lg:rounded-lg">
          <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            <tr>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[8rem] z-10 dark:bg-zinc-950">{t("nameZh")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[8rem] z-10 dark:bg-zinc-950">{t("nameEn")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[8rem] z-10 dark:bg-zinc-950">{t("category")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[8rem] z-10 dark:bg-zinc-950">{ti("category")}</th>
            </tr>
          </thead>
          <tbody>
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-zinc-500">
                  {t("empty")}
                </td>
              </tr>
            )}
            {loading && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-zinc-500">
                  {tc("loading")}
                </td>
              </tr>
            )}
            {rows.map((s) => (
              <tr key={s.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-900">
                <td className="px-4 py-3 font-medium">{s.nameZh}</td>
                <td className="px-4 py-3">{s.nameEn ?? "—"}</td>
                <td className="px-4 py-3">
                  {s.category === "FLOWER" ? ti("category_FLOWER") : ti("category_SUPPLY")}
                </td>
                <td className="px-4 py-3 text-zinc-500">{t("itemsCount", { count: s._count.items })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form
        onSubmit={submit}
        className="h-fit rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950"
      >
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{t("new")}</h2>
        <div className="mt-4 space-y-4">
          <div>
            <label className={label}>{t("nameZh")} *</label>
            <input
              className={input}
              required
              value={form.nameZh}
              onChange={(e) => setForm({ ...form, nameZh: e.target.value })}
            />
          </div>
          <div>
            <label className={label}>{t("nameEn")}</label>
            <input
              className={input}
              value={form.nameEn}
              onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
            />
          </div>
        </div>
        {feedback && <p className="mt-3 text-sm text-emerald-600 dark:text-emerald-400">{feedback}</p>}
        {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <button
          type="submit"
          className="mt-4 w-full rounded-full bg-zinc-900 px-5 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {tc("create")}
        </button>
      </form>
    </div>
  );
}
