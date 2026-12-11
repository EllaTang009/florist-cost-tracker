"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { displayName, errorMessage } from "@/lib/format";
import type { ItemDTO, SubcategoryDTO } from "@/lib/types";

export default function ItemsBrowser() {
  const t = useTranslations("items");
  const ti = useTranslations("items");
  const tunits = useTranslations("units");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();

  const [items, setItems] = useState<ItemDTO[]>([]);
  const [subcategories, setSubcategories] = useState<SubcategoryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // success message handed over from the item form (?saved=created|1),
  // read once at mount and stripped from the URL so a refresh won't repeat it
  const [savedKind, setSavedKind] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    return params.get("saved");
  });
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  // client-side: focus items still missing their Chinese name
  const [missingZhOnly, setMissingZhOnly] = useState(false);

  useEffect(() => {
    const search = new URLSearchParams();
    if (q) search.set("q", q);
    if (category) search.set("category", category);
    if (subcategoryId) search.set("subcategoryId", subcategoryId);
    if (showInactive) search.set("includeInactive", "1");
    apiFetch<{ items: ItemDTO[] }>(`/api/items?${search}`)
      .then((data) => {
        setItems(data.items);
        setError(null);
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => setLoading(false));
  }, [q, category, subcategoryId, showInactive, te, reloadKey]);

  useEffect(() => {
    apiFetch<{ subcategories: SubcategoryDTO[] }>("/api/subcategories")
      .then((d) => setSubcategories(d.subcategories))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (savedKind == null) return;
    const params = new URLSearchParams(window.location.search);
    params.delete("saved");
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  async function toggleActive(item: ItemDTO) {
    setError(null);
    setSavedKind(null);
    try {
      await apiFetch(`/api/items/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      setSavedKind(item.isActive ? "deactivated" : "activated");
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  const filteredSubcats = subcategories.filter(
    (s) => !category || s.category === category
  );

  // "Missing Chinese name" filter — applied client-side over the fetch
  const visibleItems = missingZhOnly ? items.filter((i) => !i.nameZh) : items;

  return (
    <div className="mt-6">
      <div className="z-20 bg-zinc-50 py-2 dark:bg-black md:sticky md:top-[8rem]">
        <input
          type="search"
          placeholder={t("searchPlaceholder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="w-56 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setSubcategoryId("");
          }}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        >
          <option value="">{t("allCategories")}</option>
          <option value="FLOWER">{ti("category_FLOWER")}</option>
          <option value="SUPPLY">{ti("category_SUPPLY")}</option>
        </select>
        <select
          value={subcategoryId}
          onChange={(e) => setSubcategoryId(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        >
          <option value="">{t("allSubcategories")}</option>
          {filteredSubcats.map((s) => (
            <option key={s.id} value={s.id}>
              {displayName(locale, s)}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="h-4 w-4"
          />
          {t("showInactive")}
        </label>
        <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input
            type="checkbox"
            checked={missingZhOnly}
            onChange={(e) => setMissingZhOnly(e.target.checked)}
            className="h-4 w-4"
          />
          {t("filterMissingZh")}
        </label>
        <div className="ml-auto flex gap-3">
          <Link
            href="/subcategories"
            className="rounded-full border border-zinc-300 px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {t("manageSubcategories")}
          </Link>
          <Link
            href="/items/new"
            className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            {t("new")}
          </Link>
        </div>
      </div>

      {error && (
        <p className="mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
      {!error && savedKind && (
        <p className="mt-4 rounded-lg border border-green-300 bg-green-50 px-4 py-2 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300">
          {savedKind === "created" ? t("itemCreated") : savedKind === "deactivated" ? t("deactivated") : savedKind === "activated" ? t("activated") : t("itemSaved")}
        </p>
      )}

      <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-200 bg-white lg:overflow-visible dark:border-zinc-800 dark:bg-zinc-950">
        <table className="w-full text-left text-sm lg:rounded-lg">
          <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            <tr>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("nameZh")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("nameEn")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("category")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("subcategory")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("baseUnit")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("aliases")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("status")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{tc("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {!loading && visibleItems.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                  {q || category || subcategoryId || missingZhOnly ? t("noResults") : t("empty")}
                </td>
              </tr>
            )}
            {loading && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                  {tc("loading")}
                </td>
              </tr>
            )}
            {visibleItems.map((item) => (
              <tr
                key={item.id}
                className={
                  item.isActive
                    ? "border-b border-zinc-100 last:border-0 dark:border-zinc-900"
                    : "border-b border-zinc-100 text-zinc-400 last:border-0 dark:border-zinc-900 dark:text-zinc-500"
                }
              >
                <td className="px-4 py-3 font-medium">
                  <Link href={`/items/${item.id}/edit`} className="hover:underline">
                    {item.nameZh || "—"}
                  </Link>
                  {!item.nameZh && (
                    <span className="ml-2 inline-block rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-normal text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      {t("noZhName")}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">{item.nameEn ?? "—"}</td>
                <td className="px-4 py-3">{ti(`category_${item.category}`)}</td>
                <td className="px-4 py-3">
                  {item.subcategory ? displayName(locale, item.subcategory) : "—"}
                </td>
                <td className="px-4 py-3">{tunits(item.baseUnit)}</td>
                <td className="max-w-56 px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {item.aliases.slice(0, 3).map((a) => (
                      <span
                        key={a.id}
                        className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                      >
                        {a.alias}
                      </span>
                    ))}
                    {item.aliases.length > 3 && (
                      <span className="text-xs text-zinc-400">
                        +{item.aliases.length - 3}
                      </span>
                    )}
                    {item.aliases.length === 0 && "—"}
                  </div>
                </td>
                <td className="px-4 py-3">
                  {item.isActive ? tc("active") : tc("inactive")}
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-2">
                    <Link
                      href={`/items/${item.id}/edit`}
                      className="rounded-lg border border-zinc-300 px-3 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      {tc("edit")}
                    </Link>
                    <button
                      type="button"
                      onClick={() => toggleActive(item)}
                      className="rounded-lg border border-zinc-300 px-3 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      {item.isActive ? tc("deactivate") : tc("activate")}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
