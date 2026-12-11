"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { displayName, errorMessage, formatDate } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/currency";
import { factorMustBeInteger } from "@/lib/units";
import type { Unit } from "@prisma/client";
import type { ItemDTO, ProductDTO, SaleDTO } from "@/lib/types";

const input =
  "rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const label = "block text-sm font-medium text-zinc-700 dark:text-zinc-300";

type AdjustLine = { itemId: number; quantity: string };
type StockWarning = { itemId: number; name: string; stock: number };

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function SalesBrowser({ baseCurrency }: { baseCurrency: string }) {
  const t = useTranslations("sales");
  const tu = useTranslations("units");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();
  const money = (v: number) => formatMoney(v, baseCurrency as Currency, locale);

  const [sales, setSales] = useState<SaleDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [items, setItems] = useState<ItemDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [deletedMsg, setDeletedMsg] = useState<string | null>(null);

  // record-sale form
  const [date, setDate] = useState(todayStr());
  const [productId, setProductId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unitPrice, setUnitPrice] = useState("");
  const [note, setNote] = useState("");
  const [adjust, setAdjust] = useState(false);
  const [lines, setLines] = useState<AdjustLine[]>([]);
  const [warnings, setWarnings] = useState<StockWarning[]>([]);
  const [saving, setSaving] = useState(false);

  // history filter (client-side, like the other list pages' search bars)
  const [historyQuery, setHistoryQuery] = useState("");

  const visibleSales = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return sales;
    return sales.filter((s) =>
      `${s.product.nameZh ?? ""} ${s.product.nameEn ?? ""} ${s.variant?.title ?? ""} ${s.saleDate}`
        .toLowerCase()
        .includes(q)
    );
  }, [sales, historyQuery]);

  useEffect(() => {
    Promise.all([
      apiFetch<{ sales: SaleDTO[] }>("/api/sales"),
      apiFetch<{ products: ProductDTO[] }>("/api/products"),
      apiFetch<{ items: ItemDTO[] }>("/api/items"),
    ])
      .then(([s, p, i]) => {
        setSales(s.sales);
        setProducts(p.products.filter((pr) => pr.isActive));
        setItems(i.items);
        setError(null);
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => setLoading(false));
  }, [te, reloadKey]);

  // prefill price when the variant changes (product pick resets the variant)
  function pickProduct(id: string) {
    setProductId(id);
    const p = products.find((x) => x.id === Number(id));
    const first = p?.variants.find((v) => v.isActive) ?? p?.variants[0];
    setVariantId(first ? String(first.id) : "");
    if (first) setUnitPrice(String(Number(first.price)));
  }

  function pickVariant(id: string) {
    setVariantId(id);
    const v = products
      .find((x) => x.id === Number(productId))
      ?.variants.find((x) => x.id === Number(id));
    if (v) setUnitPrice(String(Number(v.price)));
  }

  const selectedVariant = products
    .find((p) => p.id === Number(productId))
    ?.variants.find((v) => v.id === Number(variantId));

  // effective recipe: manual adjustment, else the variant recipe × quantity
  const effectiveLines: { itemId: number; quantity: number }[] = useMemo(() => {
    const qty = Number(quantity) || 0;
    if (!selectedVariant) return [];
    if (adjust) {
      return lines
        .map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) || 0 }))
        .filter((l) => l.quantity !== 0);
    }
    return selectedVariant.lines.map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) * qty }));
  }, [selectedVariant, quantity, adjust, lines]);

  function toggleAdjust(on: boolean) {
    setAdjust(on);
    const qty = Number(quantity) || 0;
    if (on && selectedVariant) {
      setLines(selectedVariant.lines.map((l) => ({ itemId: l.itemId, quantity: String(Number(l.quantity) * qty) })));
    }
  }

  // apply an adjusted recipe to the current quantity
  function changeQuantity(v: string) {
    setQuantity(v);
    if (adjust) {
      const qty = Number(v) || 0;
      if (selectedVariant && !lines.length) {
        setLines(selectedVariant.lines.map((l) => ({ itemId: l.itemId, quantity: String(Number(l.quantity) * qty) })));
      }
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);
    setSaving(true);
    try {
      const body = JSON.stringify({
        saleDate: date,
        productId: Number(productId),
        productVariantId: Number(variantId),
        quantity: Number(quantity),
        unitPrice: unitPrice === "" ? null : Number(unitPrice),
        note: note || null,
        ...(adjust
          ? { lines: lines.filter((l) => l.itemId && Number(l.quantity) !== 0).map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) })) }
          : {}),
      });
      const res = await apiFetch<{ sale: SaleDTO; warnings: StockWarning[] }>("/api/sales", {
        method: "POST",
        body,
      });
      setWarnings(res.warnings);
      setSavedMsg(t("saved"));
      setReloadKey((k) => k + 1);
      setSaving(false);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
      setSaving(false);
    }
  }

  async function remove(id: number) {
    setError(null);
    try {
      await apiFetch(`/api/sales/${id}`, { method: "DELETE" });
      setDeletedMsg(t("deletedSale"));
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  return (
    <div className="mt-6 space-y-8">
      <form
        onSubmit={save}
        className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950"
      >
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{t("recordTitle")}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label className={label}>{t("date")}</label>
            <input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className={label}>{t("product")} *</label>
            <select className={input} value={productId} onChange={(e) => pickProduct(e.target.value)}>
              <option value="">{tc("select")}</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {displayName(locale, p)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label}>{t("variant")} *</label>
            <select className={input} value={variantId} onChange={(e) => pickVariant(e.target.value)} disabled={!productId}>
              <option value="">{tc("select")}</option>
              {(products
                .find((p) => p.id === Number(productId))
                ?.variants.filter((v) => v.isActive) ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title} — {money(v.price)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label}>{t("quantity")}</label>
            <input type="number" min="1" step="1" className={input} value={quantity} onChange={(e) => changeQuantity(e.target.value)} />
          </div>
          <div>
            <label className={label}>{t("unitPrice")}</label>
            <input type="number" min="0" step="0.01" className={input} value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
          </div>
          <div>
            <label className={label}>{t("note")}</label>
            <input className={input} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>

        <label className="mt-4 flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input type="checkbox" checked={adjust} onChange={(e) => toggleAdjust(e.target.checked)} />
          {t("adjustRecipe")}
        </label>

        {adjust && (
          <div className="mt-3 space-y-2">
            {lines.map((l, idx) => {
              const item = items.find((it) => it.id === l.itemId);
              const whole = item ? factorMustBeInteger(item.baseUnit as Unit) : true;
              return (
                <div key={idx} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-52 text-sm">
                    {item ? displayName(locale, item) : "—"} {item ? `(${tu(item.baseUnit)})` : ""}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step={whole ? "1" : "0.001"}
                    inputMode={whole ? "numeric" : "decimal"}
                    className={`${input} w-24`}
                    value={l.quantity}
                    onChange={(e) => setLines(lines.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))}
                  />
                  <button type="button" className="text-sm text-red-600 hover:underline dark:text-red-400" onClick={() => setLines(lines.filter((_, i) => i !== idx))}>
                    {tc("remove")}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {effectiveLines.length > 0 && (
          <p className="mt-3 text-xs text-zinc-400">
            {effectiveLines
              .map((l) => {
                const item = items.find((it) => it.id === l.itemId);
                return `${item ? displayName(locale, item) : `#${l.itemId}`} × ${l.quantity}`;
              })
              .join(" + ")}
          </p>
        )}

        {warnings.length > 0 && (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-600 dark:text-amber-400">
            {warnings.map((w) => (
              <li key={w.itemId}>{t("negativeStock", { name: w.name, stock: w.stock })}</li>
            ))}
          </ul>
        )}
        {savedMsg && <p className="mt-3 text-sm text-green-600 dark:text-green-400">{savedMsg}</p>}
        {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={saving || !productId || !variantId}
          className="mt-4 rounded-full bg-zinc-900 px-6 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {t("saveSale")}
        </button>
      </form>

      <div>
        {deletedMsg && <p className="text-sm text-green-600 dark:text-green-400">{deletedMsg}</p>}
        <div className="z-20 bg-zinc-50 py-2 dark:bg-black md:sticky md:top-[8rem]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{t("historyTitle")}</h2>
            <input
              type="search"
              className={`${input} w-56`}
              placeholder={t("searchHistory")}
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="mt-3 overflow-x-auto rounded-xl border border-zinc-200 lg:overflow-visible dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("date")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("product")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("quantity")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("revenue")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("cost")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("profit")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("margin")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900"></th>
              </tr>
            </thead>
            <tbody>
              {visibleSales.map((s) => {
                const profit = s.revenue - s.cogs;
                return (
                  <tr key={s.id} className="border-t border-zinc-200 dark:border-zinc-800">
                    <td className="px-4 py-2">{formatDate(s.saleDate, locale)}</td>
                    <td className="px-4 py-2">
                      {s.product.nameZh}
                      {s.product.nameEn ? ` / ${s.product.nameEn}` : ""}
                      {s.variant?.title ? ` — ${s.variant.title}` : ""}
                    </td>
                    <td className="px-4 py-2 tabular-nums">{Number(s.quantity)}</td>
                    <td className="px-4 py-2 tabular-nums">{money(Number(s.revenue))}</td>
                    <td className="px-4 py-2 tabular-nums">{money(Number(s.cogs))}</td>
                    <td className={`px-4 py-2 tabular-nums ${profit < 0 ? "text-red-600 dark:text-red-400" : ""}`}>
                      {money(profit)}
                    </td>
                    <td className="px-4 py-2 tabular-nums">
                      {s.revenue > 0 ? `${((profit / s.revenue) * 100).toFixed(1)}%` : "—"}
                    </td>
                    <td className="px-4 py-2">
                      <button className="text-red-600 hover:underline dark:text-red-400" onClick={() => remove(s.id)}>
                        {tc("remove")}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {visibleSales.length === 0 && !loading && (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-zinc-400">
                    {sales.length === 0 ? t("noSales") : t("noResults")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
