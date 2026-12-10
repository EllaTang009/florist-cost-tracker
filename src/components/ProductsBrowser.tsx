"use client";

import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { displayName, errorMessage } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/currency";
import { factorMustBeInteger } from "@/lib/units";
import type { Unit } from "@prisma/client";
import type { ItemDTO, ProductDTO, ProductListRow, StockRow } from "@/lib/types";

const input =
  "rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const label = "block text-sm font-medium text-zinc-700 dark:text-zinc-300";

type DraftLine = { itemId: number; quantity: string };

const emptyForm = {
  nameZh: "",
  nameEn: "",
  defaultPrice: "",
  photoId: null as number | null,
  photoUrl: null as string | null,
  isActive: true,
  lines: [] as DraftLine[],
};

export default function ProductsBrowser({ baseCurrency }: { baseCurrency: string }) {
  const t = useTranslations("products");
  const tu = useTranslations("units");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();
  const money = (v: number) => formatMoney(v, baseCurrency as Currency, locale);

  const [rows, setRows] = useState<ProductListRow[]>([]);
  const [items, setItems] = useState<ItemDTO[]>([]);
  const [avgByItem, setAvgByItem] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // form state (null = list view, "new" = create, number = edit id)
  const [editingId, setEditingId] = useState<number | "new" | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ products: ProductListRow[] }>("/api/products"),
      apiFetch<{ items: ItemDTO[] }>("/api/items"),
      apiFetch<{ rows: StockRow[] }>("/api/stock"),
    ])
      .then(([p, i, s]) => {
        setRows(p.products);
        setItems(i.items.filter((it) => it.isActive));
        const map: Record<number, number> = {};
        for (const row of s.rows) {
          if (row.avgCost != null) map[row.itemId] = row.avgCost;
        }
        setAvgByItem(map);
        setError(null);
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => setLoading(false));
  }, [te, reloadKey]);

  function startCreate() {
    setForm(emptyForm);
    setEditingId("new");
  }

  function startEdit(p: ProductListRow) {
    apiFetch<{ product: ProductDTO }>(`/api/products/${p.id}`)
      .then(({ product }) => {
        setForm({
          nameZh: product.nameZh ?? "",
          nameEn: product.nameEn ?? "",
          defaultPrice: String(product.defaultPrice),
          photoId: product.photo?.id ?? null,
          photoUrl: product.photo?.url ?? null,
          isActive: product.isActive,
          lines: product.lines.map((l) => ({ itemId: l.itemId, quantity: String(l.quantity) })),
        });
        setEditingId(p.id);
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)));
  }

  function setLine(idx: number, patch: Partial<DraftLine>) {
    setForm((f) => ({
      ...f,
      lines: f.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)),
    }));
  }

  // Live recipe cost preview: each line priced with the item's current
  // average cost (missing purchases show as unknown).
  const preview = useMemo(() => {
    let cost = 0;
    let unknown = false;
    for (const l of form.lines) {
      const avg = avgByItem[l.itemId];
      const qty = Number(l.quantity) || 0;
      if (avg == null) unknown = true;
      else cost += avg * qty;
    }
    const price = Number(form.defaultPrice) || 0;
    const profit = price - cost;
    return { cost, unknown, profit, marginPct: price > 0 ? (profit / price) * 100 : null };
  }, [form.lines, form.defaultPrice, avgByItem]);

  async function uploadPhoto(file: File) {
    const fd = new FormData();
    fd.append("files", file);
    const data = await apiFetch<{ files: { id: number; url: string }[] }>("/api/photos", {
      method: "POST",
      body: fd,
    });
    setForm((f) => ({ ...f, photoId: data.files[0].id, photoUrl: data.files[0].url }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = JSON.stringify({
        nameZh: form.nameZh || null,
        nameEn: form.nameEn || null,
        defaultPrice: Number(form.defaultPrice) || 0,
        photoId: form.photoId,
        isActive: form.isActive,
        lines: form.lines.map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) })),
      });
      if (editingId === "new") {
        await apiFetch("/api/products", { method: "POST", body });
      } else if (editingId != null) {
        await apiFetch(`/api/products/${editingId}`, { method: "PUT", body });
      }
      setEditingId(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
      setSaving(false);
    }
  }

  async function toggleActive(p: ProductListRow) {
    try {
      await apiFetch(`/api/products/${p.id}`, {
        method: "PUT",
        body: JSON.stringify({ isActive: !p.isActive }),
      });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  const editing = editingId != null;

  return (
    <div className="mt-6">
      {!editing && (
        <div className="flex items-center justify-end">
          <button
            onClick={startCreate}
            className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            {t("newProduct")}
          </button>
        </div>
      )}

      {editing && (
        <form
          onSubmit={save}
          className="mt-4 rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={label}>{t("nameZh")}</label>
              <input className={input} value={form.nameZh} onChange={(e) => setForm({ ...form, nameZh: e.target.value })} />
            </div>
            <div>
              <label className={label}>{t("nameEn")}</label>
              <input className={input} value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} />
            </div>
            <div>
              <label className={label}>{t("defaultPrice")}</label>
              <input
                type="number"
                min="0"
                step="0.01"
                className={input}
                value={form.defaultPrice}
                onChange={(e) => setForm({ ...form, defaultPrice: e.target.value })}
              />
            </div>
            <div>
              <label className={label}>{t("photo")}</label>
              {form.photoUrl ? (
                <div className="flex items-center gap-3">
                  <Image src={form.photoUrl} alt="" width={48} height={48} unoptimized className="h-12 w-12 rounded-lg object-cover" />
                  <button type="button" className="text-sm text-red-600 hover:underline dark:text-red-400" onClick={() => setForm({ ...form, photoId: null, photoUrl: null })}>
                    {tc("remove")}
                  </button>
                </div>
              ) : (
                <input
                  type="file"
                  accept="image/*"
                  className="block w-full text-sm"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) uploadPhoto(file).catch((err) => setError(errorMessage(te, (err as ApiClientError).code)));
                  }}
                />
              )}
            </div>
          </div>

          <div className="mt-5">
            <label className={label}>{t("recipe")}</label>
            <p className="mt-1 text-xs text-zinc-400">{t("recipeHint")}</p>
            <div className="mt-2 space-y-2">
              {form.lines.map((l, idx) => {
                const item = items.find((it) => it.id === l.itemId);
                const whole = item ? factorMustBeInteger(item.baseUnit as Unit) : true;
                const avg = avgByItem[l.itemId];
                const lineCost = avg != null ? avg * (Number(l.quantity) || 0) : null;
                return (
                  <div key={idx} className="flex flex-wrap items-center gap-2">
                    <select
                      className={`${input} min-w-52`}
                      value={l.itemId}
                      onChange={(e) => setLine(idx, { itemId: Number(e.target.value) })}
                    >
                      <option value="">{tc("select")}</option>
                      {items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {displayName(locale, it)} ({tu(it.baseUnit)})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={whole ? "1" : "0.001"}
                      step={whole ? "1" : "0.001"}
                      inputMode={whole ? "numeric" : "decimal"}
                      className={`${input} w-24`}
                      value={l.quantity}
                      onChange={(e) => setLine(idx, { quantity: e.target.value })}
                    />
                    <span className="w-16 text-xs text-zinc-400">{item ? tu(item.baseUnit as Unit) : ""}</span>
                    <span className="w-20 text-sm tabular-nums text-zinc-500">
                      {lineCost != null ? money(lineCost) : "?"}
                    </span>
                    <button type="button" className="text-sm text-red-600 hover:underline dark:text-red-400" onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, i) => i !== idx) }))}>
                      {tc("remove")}
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, { itemId: 0, quantity: "1" }] }))}
              >
                {t("addLine")}
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span>
                {t("recipeCost")}:{" "}
                <strong className="tabular-nums">
                  {preview.unknown ? t("costUnknown") : money(preview.cost)}
                </strong>
              </span>
              <span>
                {t("grossMargin")}:{" "}
                <strong className="tabular-nums">
                  {preview.unknown || Number(form.defaultPrice) <= 0 ? "—" : money(preview.profit)}
                  {preview.marginPct != null && !preview.unknown
                    ? ` (${preview.marginPct.toFixed(1)}%)`
                    : ""}
                </strong>
              </span>
            </div>
          </div>

          {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}

          <div className="mt-6 flex gap-3">
            <button
              type="submit"
              disabled={saving || (!form.nameZh.trim() && !form.nameEn.trim()) || form.lines.length === 0}
              className="rounded-full bg-zinc-900 px-6 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
            >
              {tc("save")}
            </button>
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="rounded-full border border-zinc-300 px-6 py-2 text-sm text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {tc("cancel")}
            </button>
          </div>
        </form>
      )}

      {!editing && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th className="px-4 py-2">{t("colProduct")}</th>
                <th className="px-4 py-2">{t("colPrice")}</th>
                <th className="px-4 py-2">{t("colRecipeCost")}</th>
                <th className="px-4 py-2">{t("colMargin")}</th>
                <th className="px-4 py-2">{t("colActions")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className={`border-t border-zinc-200 dark:border-zinc-800 ${p.isActive ? "" : "opacity-50"}`}>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-3">
                      {p.photo ? (
                        <Image src={p.photo.url} alt="" width={32} height={32} unoptimized className="h-8 w-8 rounded object-cover" />
                      ) : (
                        <span className="flex h-8 w-8 items-center justify-center rounded bg-zinc-100 text-xs text-zinc-400 dark:bg-zinc-800">🌸</span>
                      )}
                      <span className="font-medium">{displayName(locale, p)}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2 tabular-nums">{money(p.defaultPrice)}</td>
                  <td className="px-4 py-2 tabular-nums">
                    {p.recipeCost == null ? t("costUnknown") : money(p.recipeCost)}
                  </td>
                  <td className="px-4 py-2 tabular-nums">
                    {p.recipeCost == null || p.margin == null || p.marginPct == null
                      ? "—"
                      : `${money(p.margin)} (${p.marginPct.toFixed(1)}%)`}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex gap-3">
                      <button className="text-zinc-600 hover:underline dark:text-zinc-300" onClick={() => startEdit(p)}>
                        {tc("edit")}
                      </button>
                      <button className="text-zinc-600 hover:underline dark:text-zinc-300" onClick={() => toggleActive(p)}>
                        {p.isActive ? tc("deactivate") : tc("activate")}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && !loading && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-zinc-400">
                    {t("noProducts")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {error && !editing && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
