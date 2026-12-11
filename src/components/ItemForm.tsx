"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { errorMessage } from "@/lib/format";
import { baseUnitsFor, purchaseUnitsFor, factorMustBeInteger } from "@/lib/units";
import type { Unit } from "@prisma/client";
import type { ItemDTO, SubcategoryDTO } from "@/lib/types";

const input =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none disabled:bg-zinc-100 disabled:text-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:disabled:bg-zinc-800";
const label = "block text-xs font-medium text-zinc-600 dark:text-zinc-400";

type Category = "FLOWER" | "SUPPLY";

export default function ItemForm({ itemId }: { itemId?: number }) {
  const t = useTranslations("items");
  const tp = useTranslations("purchases");
  const tu = useTranslations("units");
  const tc = useTranslations("common");
  const te = useTranslations();
  const router = useRouter();

  const [subcategories, setSubcategories] = useState<SubcategoryDTO[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aliasError, setAliasError] = useState<string | null>(null);
  const [aliasInput, setAliasInput] = useState("");
  const [aliases, setAliases] = useState<{ id?: number; alias: string }[]>([]);
  const [form, setForm] = useState({
    nameZh: "",
    nameEn: "",
    category: "FLOWER" as Category,
    baseUnit: "STEM",
    subcategoryId: "",
    defaultPurchaseUnit: "BUNCH",
    defaultConversionFactor: "",
    lowStockThreshold: "",
    notes: "",
  });

  // load subcategories + (in edit mode) the item
  useEffect(() => {
    apiFetch<{ subcategories: SubcategoryDTO[] }>("/api/subcategories")
      .then((d) => setSubcategories(d.subcategories))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!itemId) return;
    apiFetch<{ item: ItemDTO }>(`/api/items/${itemId}`)
      .then(({ item }) => {
        setForm({
          nameZh: item.nameZh ?? "",
          nameEn: item.nameEn ?? "",
          category: item.category,
          baseUnit: item.baseUnit,
          subcategoryId: item.subcategoryId ? String(item.subcategoryId) : "",
          defaultPurchaseUnit: item.defaultPurchaseUnit ?? "",
          defaultConversionFactor: item.defaultConversionFactor
            ? String(Number(item.defaultConversionFactor))
            : "",
          lowStockThreshold: item.lowStockThreshold ? String(Number(item.lowStockThreshold)) : "",
          notes: item.notes ?? "",
        });
        setAliases(item.aliases.map((a) => ({ id: a.id, alias: a.alias })));
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)));
  }, [itemId, te]);

  function switchCategory(category: Category) {
    const baseUnit = category === "FLOWER" ? "STEM" : "SHEET";
    const defaultUnit = category === "FLOWER" ? "BUNCH" : "";
    setForm({
      ...form,
      category,
      baseUnit,
      subcategoryId: "",
      defaultPurchaseUnit: defaultUnit,
      defaultConversionFactor: "",
    });
  }

  const factorNeeded =
    form.defaultPurchaseUnit !== "" && form.defaultPurchaseUnit !== form.baseUnit;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = JSON.stringify({
        nameZh: form.nameZh || null,
        nameEn: form.nameEn || null,
        category: form.category,
        baseUnit: form.baseUnit,
        subcategoryId: form.category === "SUPPLY" && form.subcategoryId ? Number(form.subcategoryId) : null,
        defaultPurchaseUnit: form.defaultPurchaseUnit || null,
        defaultConversionFactor:
          form.defaultPurchaseUnit && factorNeeded && form.defaultConversionFactor
            ? Number(form.defaultConversionFactor)
            : null,
        notes: form.notes || null,
        lowStockThreshold: form.lowStockThreshold ? Number(form.lowStockThreshold) : null,
        ...(itemId ? {} : { aliases: aliases.map((a) => a.alias) }),
      });
      if (itemId) {
        await apiFetch(`/api/items/${itemId}`, { method: "PATCH", body });
      } else {
        await apiFetch("/api/items", { method: "POST", body });
      }
      router.push(itemId ? "/items?saved=1" : "/items?saved=created");
    } catch (err) {
      const apiErr = err as ApiClientError;
      if (apiErr.code === "ALIAS_TAKEN") {
        setAliasError(errorMessage(te, apiErr.code, apiErr.params));
      } else {
        setError(errorMessage(te, apiErr.code, apiErr.params));
      }
      setSaving(false);
    }
  }

  async function addAlias() {
    const alias = aliasInput.trim();
    if (!alias) return;
    setAliasError(null);
    if (aliases.some((a) => a.alias.toLowerCase() === alias.toLowerCase())) {
      setAliasInput("");
      return;
    }
    if (itemId) {
      try {
        const res = await apiFetch<{ alias: { id: number; alias: string } }>(
          `/api/items/${itemId}/aliases`,
          { method: "POST", body: JSON.stringify({ alias }) }
        );
        setAliases([...aliases, { id: res.alias.id, alias: res.alias.alias }]);
        setAliasInput("");
      } catch (err) {
        const apiErr = err as ApiClientError;
        setAliasError(errorMessage(te, apiErr.code, apiErr.params));
      }
    } else {
      setAliases([...aliases, { alias }]);
      setAliasInput("");
    }
  }

  async function removeAlias(entry: { id?: number; alias: string }) {
    setAliasError(null);
    if (itemId && entry.id) {
      try {
        await apiFetch(`/api/items/${itemId}/aliases/${entry.id}`, { method: "DELETE" });
      } catch (err) {
        setAliasError(errorMessage(te, (err as ApiClientError).code));
        return;
      }
    }
    setAliases(aliases.filter((a) => a !== entry));
  }

  const baseUnitOptions = baseUnitsFor(form.category);
  const purchaseUnitOptions = purchaseUnitsFor(form.category);
  const relevantSubcats = subcategories.filter((s) => s.category === form.category);

  return (
    <form
      onSubmit={save}
      className="mt-6 rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label}>{t("category")} *</label>
          <select
            className={input}
            value={form.category}
            onChange={(e) => switchCategory(e.target.value as Category)}
          >
            <option value="FLOWER">{t("category_FLOWER")}</option>
            <option value="SUPPLY">{t("category_SUPPLY")}</option>
          </select>
        </div>
        <div>
          <label className={label}>{t("baseUnit")} *</label>
          <select
            className={input}
            value={form.baseUnit}
            disabled={form.category === "FLOWER"}
            onChange={(e) => setForm({ ...form, baseUnit: e.target.value })}
          >
            {baseUnitOptions.map((u) => (
              <option key={u} value={u}>
                {tu(u)}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-zinc-400">{t("baseUnitHint")}</p>
        </div>
        <div>
          <label className={label}>{t("nameZh")}</label>
          <input
            className={input}
            value={form.nameZh}
            onChange={(e) => setForm({ ...form, nameZh: e.target.value })}
          />
          <p className="mt-1 text-xs text-zinc-400">{t("nameHint")}</p>
        </div>
        <div>
          <label className={label}>{t("nameEn")}</label>
          <input
            className={input}
            value={form.nameEn}
            onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
          />
        </div>
        {form.category === "SUPPLY" && (
          <div>
            <label className={label}>{t("subcategory")}</label>
            <select
              className={input}
              value={form.subcategoryId}
              onChange={(e) => setForm({ ...form, subcategoryId: e.target.value })}
            >
              <option value="">{tc("none")}</option>
              {relevantSubcats.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nameZh}
                  {s.nameEn ? ` / ${s.nameEn}` : ""}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className={label}>{t("defaultPurchaseUnit")}</label>
          <select
            className={input}
            value={form.defaultPurchaseUnit}
            onChange={(e) => {
              setForm({ ...form, defaultPurchaseUnit: e.target.value, defaultConversionFactor: "" });
            }}
          >
            <option value="">{tc("none")}</option>
            {purchaseUnitOptions.map((u) => (
              <option key={u} value={u}>
                {tu(u)}
              </option>
            ))}
          </select>
        </div>
        {factorNeeded && (
          <div>
            <label className={label}>{t("defaultConversionFactor")}</label>
            <input
              type="number"
              min={factorMustBeInteger(form.baseUnit as Unit) ? "1" : "0.0001"}
              step={factorMustBeInteger(form.baseUnit as Unit) ? "1" : "0.0001"}
              inputMode={factorMustBeInteger(form.baseUnit as Unit) ? "numeric" : "decimal"}
              className={input}
              value={form.defaultConversionFactor}
              onChange={(e) => setForm({ ...form, defaultConversionFactor: e.target.value })}
            />
            <p className="mt-1 text-xs text-zinc-400">{t("defaultConversionFactorHint")}</p>
            {factorMustBeInteger(form.baseUnit as Unit) && (
              <p className="mt-1 text-xs text-zinc-400">{tp("factorWhole")}</p>
            )}
          </div>
        )}
        <div>
          <label className={label}>{t("lowStockThreshold")}</label>
          <input
            type="number"
            min="0"
            step={factorMustBeInteger(form.baseUnit as Unit) ? "1" : "0.001"}
            inputMode={factorMustBeInteger(form.baseUnit as Unit) ? "numeric" : "decimal"}
            className={input}
            value={form.lowStockThreshold}
            onChange={(e) => setForm({ ...form, lowStockThreshold: e.target.value })}
          />
          <p className="mt-1 text-xs text-zinc-400">{t("lowStockThresholdHint")}</p>
        </div>
        <div className="sm:col-span-2">
          <label className={label}>{t("notes")}</label>
          <textarea
            className={input}
            rows={2}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </div>
      </div>

      <div className="mt-6">
        <label className={label}>{t("aliases")}</label>
        <p className="mt-1 text-xs text-zinc-400">{t("aliasesHint")}</p>
        <div className="mt-2 flex gap-2">
          <input
            className={input}
            placeholder={t("aliasPlaceholder")}
            value={aliasInput}
            onChange={(e) => setAliasInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addAlias();
              }
            }}
          />
          <button
            type="button"
            onClick={addAlias}
            className="shrink-0 rounded-lg border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            {tc("add")}
          </button>
        </div>
        {aliasError && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{aliasError}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {aliases.length === 0 && (
            <span className="text-sm text-zinc-400">{t("noAliases")}</span>
          )}
          {aliases.map((a) => (
            <span
              key={a.id ?? a.alias}
              className="flex items-center gap-1 rounded-full bg-zinc-100 px-3 py-1 text-sm text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
            >
              {a.alias}
              <button
                type="button"
                aria-label={`${tc("remove")} ${a.alias}`}
                onClick={() => removeAlias(a)}
                className="text-zinc-400 hover:text-red-600 dark:hover:text-red-400"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </div>

      {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}

      <div className="mt-6 flex gap-3">
        <button
          type="submit"
          disabled={saving || (!form.nameZh.trim() && !form.nameEn.trim())}
          className="rounded-full bg-zinc-900 px-6 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {tc("save")}
        </button>
        <button
          type="button"
          onClick={() => router.push("/items")}
          className="rounded-full border border-zinc-300 px-6 py-2 text-sm text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {tc("cancel")}
        </button>
      </div>
    </form>
  );
}
