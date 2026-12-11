"use client";

import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { displayName, errorMessage } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/currency";
import type { ItemDTO, StockRow, StocktakeDTO, StocktakeListRow, WastageRow } from "@/lib/types";

const input =
  "rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const label = "block text-sm font-medium text-zinc-700 dark:text-zinc-300";

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function StockBrowser({ baseCurrency }: { baseCurrency: string }) {
  const t = useTranslations("stock");
  const [tab, setTab] = useState<"stock" | "wastage" | "stocktake">("stock");

  const tabs: { key: "stock" | "wastage" | "stocktake"; text: string }[] = [
    { key: "stock", text: t("tabStock") },
    { key: "wastage", text: t("tabWastage") },
    { key: "stocktake", text: t("tabStocktake") },
  ];

  return (
    <div className="mt-6">
      <div className="z-20 bg-zinc-50 py-2 dark:bg-black md:sticky md:top-[8rem]">
        <div className="flex gap-1 rounded-full border border-zinc-200 p-1 text-sm dark:border-zinc-800">
          {tabs.map((x) => (
            <button
              key={x.key}
              onClick={() => setTab(x.key)}
              className={`rounded-full px-4 py-1.5 ${
                tab === x.key
                  ? "bg-zinc-900 font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              }`}
            >
              {x.text}
            </button>
          ))}
        </div>
      </div>
      {tab === "stock" && <StockTab baseCurrency={baseCurrency} />}
      {tab === "wastage" && <WastageTab baseCurrency={baseCurrency} />}
      {tab === "stocktake" && <StocktakeTab baseCurrency={baseCurrency} />}
    </div>
  );
}

// ---------------- stock ----------------

function StockTab({ baseCurrency }: { baseCurrency: string }) {
  const t = useTranslations("stock");
  const tu = useTranslations("units");
  const te = useTranslations();
  const locale = useLocale();
  const money = (v: number) => formatMoney(v, baseCurrency as Currency, locale);

  const [rows, setRows] = useState<StockRow[]>([]);
  const [items, setItems] = useState<ItemDTO[]>([]);
  const [category, setCategory] = useState("");
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [thresholdEdits, setThresholdEdits] = useState<Record<number, string>>({});

  useEffect(() => {
    Promise.all([
      apiFetch<{ rows: StockRow[] }>("/api/stock"),
      apiFetch<{ items: ItemDTO[] }>("/api/items"),
    ])
      .then(([s, i]) => {
        setRows(s.rows);
        setItems(i.items);
        setError(null);
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => setLoading(false));
  }, [te, reloadKey]);

  async function saveThreshold(row: StockRow) {
    const raw = thresholdEdits[row.itemId];
    if (raw === undefined) return;
    const value = raw === "" ? null : Number(raw);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/items/${row.itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ lowStockThreshold: value }),
      });
      setThresholdEdits((m) => {
        const next = { ...m };
        delete next[row.itemId];
        return next;
      });
      setNotice(t("thresholdSaved"));
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  const itemById = new Map(items.map((i) => [i.id, i]));
  const visible = rows
    .filter((r) => !category || itemById.get(r.itemId)?.category === category)
    .filter((r) => {
      if (!problemsOnly) return true;
      if (r.stock < 0) return true;
      return r.lowStockThreshold != null && r.stock <= r.lowStockThreshold;
    });

  return (
    <div className="mt-4 space-y-4">
      <div className="z-20 bg-zinc-50 py-2 dark:bg-black md:sticky md:top-[11.5rem]">
        <div className="flex flex-wrap items-center gap-3">
          <select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{t("allCategories")}</option>
            <option value="FLOWER">{t("catFlower")}</option>
            <option value="SUPPLY">{t("catSupply")}</option>
          </select>
          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input type="checkbox" checked={problemsOnly} onChange={(e) => setProblemsOnly(e.target.checked)} />
            {t("problemsOnly")}
          </label>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-zinc-200 lg:overflow-visible dark:border-zinc-800">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
            <tr>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[15rem] z-10 dark:bg-zinc-900">{t("colItem")}</th>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[15rem] z-10 dark:bg-zinc-900">{t("colStock")}</th>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[15rem] z-10 dark:bg-zinc-900">{t("colAvgCost")}</th>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[15rem] z-10 dark:bg-zinc-900">{t("colValue")}</th>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[15rem] z-10 dark:bg-zinc-900">{t("colThreshold")}</th>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[15rem] z-10 dark:bg-zinc-900">{t("colLastTake")}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const item = itemById.get(r.itemId);
              const negative = r.stock < 0;
              const low = r.lowStockThreshold != null && r.stock <= r.lowStockThreshold;
              return (
                <tr
                  key={r.itemId}
                  className={`border-t border-zinc-200 dark:border-zinc-800 ${
                    negative ? "bg-red-50 dark:bg-red-950/40" : low ? "bg-amber-50 dark:bg-amber-950/30" : ""
                  }`}
                >
                  <td className="px-4 py-2">
                    {displayName(locale, r)}
                    <span className="ml-2 text-xs text-zinc-400">{item ? tu(item.baseUnit) : ""}</span>
                  </td>
                  <td className={`px-4 py-2 tabular-nums font-medium ${negative ? "text-red-600 dark:text-red-400" : ""}`}>
                    {r.stock}
                    {negative && <span className="ml-2 text-xs">{t("negativeBadge")}</span>}
                  </td>
                  <td className="px-4 py-2 tabular-nums">{r.avgCost == null ? "—" : money(r.avgCost)}</td>
                  <td className="px-4 py-2 tabular-nums">{money(r.value)}</td>
                  <td className="px-4 py-2">
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      placeholder="—"
                      className={`${input} w-24`}
                      value={thresholdEdits[r.itemId] ?? (r.lowStockThreshold == null ? "" : String(r.lowStockThreshold))}
                      onChange={(e) => setThresholdEdits((m) => ({ ...m, [r.itemId]: e.target.value }))}
                      onBlur={() => saveThreshold(r)}
                    />
                  </td>
                  <td className="px-4 py-2 text-zinc-500">
                    {r.lastStocktake ? r.lastStocktake.slice(0, 10) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!error && notice && <p className="text-sm text-green-600 dark:text-green-400">{notice}</p>}
      {!loading && visible.length === 0 && <p className="text-sm text-zinc-400">{t("noRows")}</p>}
      <p className="text-xs text-zinc-400">{t("stockHint")}</p>
    </div>
  );
}

// ---------------- wastage ----------------

function WastageTab({ baseCurrency }: { baseCurrency: string }) {
  const t = useTranslations("stock");
  const tu = useTranslations("units");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();
  const money = (v: number) => formatMoney(v, baseCurrency as Currency, locale);

  const [rows, setRows] = useState<WastageRow[]>([]);
  const [items, setItems] = useState<ItemDTO[]>([]);
  const [date, setDate] = useState(todayStr());
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ wastages: WastageRow[] }>("/api/wastage"),
      apiFetch<{ items: ItemDTO[] }>("/api/items"),
    ])
      .then(([w, i]) => {
        setRows(w.wastages);
        setItems(i.items.filter((it) => it.isActive));
        setError(null);
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => setLoading(false));
  }, [te, reloadKey]);

  const itemById = new Map(items.map((i) => [i.id, i]));
  // base unit of an item, falling back to the wastage row item when filtered out
  const unitOf = (id: number) => tu(itemById.get(id)?.baseUnit ?? "");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await apiFetch("/api/wastage", {
        method: "POST",
        body: JSON.stringify({ wasteDate: date, itemId: Number(itemId), quantity: Number(quantity), reason: reason || null }),
      });
      setReason("");
      setNotice(t("wastageSaved"));
      setReloadKey((k) => k + 1);
      setSaving(false);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
      setSaving(false);
    }
  }

  async function remove(id: number) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/wastage/${id}`, { method: "DELETE" });
      setNotice(t("wastageDeleted"));
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  return (
    <div className="mt-4 space-y-8">
      <form onSubmit={save} className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className={label}>{t("date")}</label>
            <input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className={label}>{t("colItem")} *</label>
            <select className={input} value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">{tc("select")}</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {displayName(locale, it)} ({tu(it.baseUnit)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label}>{t("quantity")}</label>
            <input type="number" min="0" step="0.001" className={input} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </div>
          <div>
            <label className={label}>{t("reason")}</label>
            <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
        {!error && notice && <p className="mt-3 text-sm text-green-600 dark:text-green-400">{notice}</p>}
        <button
          type="submit"
          disabled={saving || !itemId}
          className="mt-4 rounded-full bg-zinc-900 px-6 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {t("saveWastage")}
        </button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-zinc-200 lg:overflow-visible dark:border-zinc-800">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
            <tr>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("date")}</th>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("colItem")}</th>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("quantity")}</th>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("colCost")}</th>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("reason")}</th>
              <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.id} className="border-t border-zinc-200 dark:border-zinc-800">
                <td className="px-4 py-2">{w.wasteDate.slice(0, 10)}</td>
                <td className="px-4 py-2">
                  {w.item.nameZh}
                  {w.item.nameEn ? ` / ${w.item.nameEn}` : ""}
                </td>
                <td className="px-4 py-2 tabular-nums">
                  {Number(w.quantity)} {unitOf(w.itemId)}
                </td>
                <td className="px-4 py-2 tabular-nums">{money(Number(w.costBase))}</td>
                <td className="px-4 py-2 text-zinc-500">{w.reason ?? "—"}</td>
                <td className="px-4 py-2">
                  <button className="text-red-600 hover:underline dark:text-red-400" onClick={() => remove(w.id)}>
                    {tc("remove")}
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && !loading && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-zinc-400">
                  {t("noWastage")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------- stocktake ----------------

type CountLine = { itemId: number; book: number; counted: string };

function StocktakeTab({ baseCurrency }: { baseCurrency: string }) {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();
  const money = (v: number) => formatMoney(v, baseCurrency as Currency, locale);

  const [takes, setTakes] = useState<StocktakeListRow[]>([]);
  const [detail, setDetail] = useState<StocktakeDTO | null>(null);
  const [runner, setRunner] = useState<{
    id: number | null;
    takeDate: string;
    category: string;
    note: string;
    photoIds: number[];
    lines: CountLine[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<ItemDTO[]>([]);

  useEffect(() => {
    apiFetch<{ items: ItemDTO[] }>("/api/items")
      .then((d) => setItems(d.items))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    apiFetch<{ stocktakes: StocktakeListRow[] }>("/api/stocktakes")
      .then((d) => {
        setTakes(d.stocktakes);
        setError(null);
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => setLoading(false));
  }, [te, reloadKey]);

  const itemById = new Map(items.map((i) => [i.id, i]));

  async function startCount() {
    setError(null);
    try {
      const stock = await apiFetch<{ rows: StockRow[] }>("/api/stock");
      const inCat = new Set(
        items
          .filter((it) => it.isActive && (!runnerCategoryFilter || it.category === runnerCategoryFilter))
          .map((it) => it.id)
      );
      const lines: CountLine[] = stock.rows
        .filter((r) => inCat.has(r.itemId))
        .map((r) => ({ itemId: r.itemId, book: r.stock, counted: String(r.stock) }));
      setRunner({ id: null, takeDate: todayStr(), category: "", note: "", photoIds: [], lines });
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  const [runnerCategoryFilter, setRunnerCategoryFilter] = useState("");

  function setCounted(idx: number, value: string) {
    setRunner((r) => (r ? { ...r, lines: r.lines.map((l, i) => (i === idx ? { ...l, counted: value } : l)) } : r));
  }

  async function uploadPhoto(file: File) {
    const fd = new FormData();
    fd.append("files", file);
    const data = await apiFetch<{ files: { id: number; url: string }[] }>("/api/photos", { method: "POST", body: fd });
    setRunner((r) => (r ? { ...r, photoIds: [...r.photoIds, data.files[0].id] } : r));
  }

  async function saveDraft() {
    if (!runner) return;
    setError(null);
    setSaving(true);
    try {
      const body = JSON.stringify({
        takeDate: runner.takeDate,
        note: runner.note || null,
        photoIds: runner.photoIds,
        lines: runner.lines.map((l) => ({ itemId: l.itemId, countedQty: Number(l.counted) || 0 })),
      });
      if (runner.id == null) {
        await apiFetch("/api/stocktakes", { method: "POST", body });
      } else {
        await apiFetch(`/api/stocktakes/${runner.id}`, { method: "PUT", body });
      }
      setRunner(null);
      setNotice(t("draftSaved"));
      setReloadKey((k) => k + 1);
      setSaving(false);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
      setSaving(false);
    }
  }

  async function confirmTake(id: number) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/stocktakes/${id}`, { method: "PUT", body: JSON.stringify({ confirm: true }) });
      setNotice(t("takeConfirmed"));
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  async function openDraft(id: number) {
    setError(null);
    try {
      const { stocktake } = await apiFetch<{ stocktake: StocktakeDTO }>(`/api/stocktakes/${id}`);
      setRunner({
        id: stocktake.id,
        takeDate: stocktake.takeDate.slice(0, 10),
        category: "",
        note: stocktake.note ?? "",
        photoIds: stocktake.photos.map((p) => p.id),
        lines: stocktake.lines.map((l) => ({ itemId: l.itemId, book: Number(l.bookQty), counted: String(Number(l.countedQty)) })),
      });
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  async function discard(id: number) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/stocktakes/${id}`, { method: "DELETE" });
      setNotice(t("takeDiscarded"));
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  async function openDetail(id: number) {
    setError(null);
    try {
      const { stocktake } = await apiFetch<{ stocktake: StocktakeDTO }>(`/api/stocktakes/${id}`);
      setDetail(stocktake);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  const drafts = takes.filter((x) => x.status === "DRAFT");
  const confirmed = takes.filter((x) => x.status === "CONFIRMED");

  return (
    <div className="mt-4 space-y-6">
      {!runner && (
        <div className="z-20 bg-zinc-50 py-2 dark:bg-black md:sticky md:top-[11.5rem]">
          <div className="flex flex-wrap items-center gap-3">
            <select
              className={input}
              value={runnerCategoryFilter}
              onChange={(e) => setRunnerCategoryFilter(e.target.value)}
            >
              <option value="">{t("allCategories")}</option>
              <option value="FLOWER">{t("catFlower")}</option>
              <option value="SUPPLY">{t("catSupply")}</option>
            </select>
            <button
              onClick={startCount}
              className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
            >
              {t("startCount")}
            </button>
          </div>
        </div>
      )}

      {runner && (
        <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className={label}>{t("date")}</label>
              <input type="date" className={input} value={runner.takeDate} onChange={(e) => setRunner({ ...runner, takeDate: e.target.value })} />
            </div>
            <div>
              <label className={label}>{t("note")}</label>
              <input className={input} value={runner.note} onChange={(e) => setRunner({ ...runner, note: e.target.value })} />
            </div>
            <div>
              <label className={label}>{t("photo")}</label>
              <input
                type="file"
                accept="image/*"
                className="block w-full text-sm"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) uploadPhoto(file).catch((err) => setError(errorMessage(te, (err as ApiClientError).code)));
                }}
              />
              {runner.photoIds.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {runner.photoIds.map((id) => (
                    <Image key={id} src={`/api/photos/${id}/file`} alt="" width={40} height={40} unoptimized className="h-10 w-10 rounded object-cover" />
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-2 py-2">{t("colItem")}</th>
                  <th className="px-2 py-2">{t("colBook")}</th>
                  <th className="px-2 py-2">{t("colCounted")}</th>
                  <th className="px-2 py-2">{t("colDiff")}</th>
                </tr>
              </thead>
              <tbody>
                {runner.lines.map((l, idx) => {
                  const item = itemById.get(l.itemId);
                  const diff = (Number(l.counted) || 0) - l.book;
                  return (
                    <tr key={l.itemId} className={`border-t border-zinc-200 dark:border-zinc-800 ${diff !== 0 ? "bg-amber-50 dark:bg-amber-950/30" : ""}`}>
                      <td className="px-2 py-1.5">{item ? displayName(locale, item) : `#${l.itemId}`}</td>
                      <td className="px-2 py-1.5 tabular-nums">{l.book}</td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min="0"
                          step="0.001"
                          className={`${input} w-24`}
                          value={l.counted}
                          onChange={(e) => setCounted(idx, e.target.value)}
                        />
                      </td>
                      <td className={`px-2 py-1.5 tabular-nums ${diff < 0 ? "text-red-600 dark:text-red-400" : diff > 0 ? "text-green-600 dark:text-green-400" : ""}`}>
                        {diff > 0 ? `+${diff}` : diff}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={saveDraft}
              className="rounded-full bg-zinc-900 px-6 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
            >
              {t("saveDraft")}
            </button>
            <button
              type="button"
              onClick={() => setRunner(null)}
              className="rounded-full border border-zinc-300 px-6 py-2 text-sm text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {tc("cancel")}
            </button>
          </div>
        </div>
      )}

      {drafts.length > 0 && (
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{t("draftsTitle")}</h2>
          <ul className="mt-2 space-y-2">
            {drafts.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 px-4 py-2 text-sm dark:border-zinc-800">
                <span>{d.takeDate.slice(0, 10)}</span>
                <span className="text-zinc-500">
                  {t("lineCount", { count: d.lineCount })}
                </span>
                {d.note && <span className="text-zinc-500">{d.note}</span>}
                <span className="ml-auto flex gap-3">
                  <button className="text-zinc-600 hover:underline dark:text-zinc-300" onClick={() => openDraft(d.id)}>
                    {tc("edit")}
                  </button>
                  <button className="text-green-600 hover:underline dark:text-green-400" onClick={() => confirmTake(d.id)}>
                    {t("confirm")}
                  </button>
                  <button className="text-red-600 hover:underline dark:text-red-400" onClick={() => discard(d.id)}>
                    {tc("remove")}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{t("historyTitle")}</h2>
        <div className="mt-2 overflow-x-auto rounded-xl border border-zinc-200 lg:overflow-visible dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("date")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("lines")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("colLoss")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("note")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900"></th>
              </tr>
            </thead>
            <tbody>
              {confirmed.map((d) => (
                <tr key={d.id} className="border-t border-zinc-200 dark:border-zinc-800">
                  <td className="px-4 py-2">{d.takeDate.slice(0, 10)}</td>
                  <td className="px-4 py-2">{d.lineCount}</td>
                  <td className={`px-4 py-2 tabular-nums ${d.loss > 0 ? "text-red-600 dark:text-red-400" : ""}`}>{money(d.loss)}</td>
                  <td className="px-4 py-2 text-zinc-500">{d.note ?? "—"}</td>
                  <td className="px-4 py-2">
                    <button className="text-zinc-600 hover:underline dark:text-zinc-300" onClick={() => openDetail(d.id)}>
                      {t("view")}
                    </button>
                  </td>
                </tr>
              ))}
              {confirmed.length === 0 && !loading && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-zinc-400">
                    {t("noTakes")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setDetail(null)}>
          <div className="max-h-[80vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-6 dark:bg-zinc-950" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                {t("takeTitle", { date: detail.takeDate.slice(0, 10) })}
              </h3>
              <button className="text-sm text-zinc-500 hover:underline" onClick={() => setDetail(null)}>
                ×
              </button>
            </div>
            {detail.note && <p className="mt-1 text-sm text-zinc-500">{detail.note}</p>}
            <table className="mt-4 w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-2 py-2">{t("colItem")}</th>
                  <th className="px-2 py-2">{t("colBook")}</th>
                  <th className="px-2 py-2">{t("colCounted")}</th>
                  <th className="px-2 py-2">{t("colDiff")}</th>
                  <th className="px-2 py-2">{t("colCost")}</th>
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l) => (
                  <tr key={l.id} className="border-t border-zinc-200 dark:border-zinc-800">
                    <td className="px-2 py-1.5">
                      {displayName(locale, l.item)}
                    </td>
                    <td className="px-2 py-1.5 tabular-nums">{Number(l.bookQty)}</td>
                    <td className="px-2 py-1.5 tabular-nums">{Number(l.countedQty)}</td>
                    <td className={`px-2 py-1.5 tabular-nums ${l.diffQty < 0 ? "text-red-600 dark:text-red-400" : l.diffQty > 0 ? "text-green-600 dark:text-green-400" : ""}`}>
                      {l.diffQty > 0 ? `+${Number(l.diffQty)}` : Number(l.diffQty)}
                    </td>
                    <td className="px-2 py-1.5 tabular-nums">{l.costBase > 0 ? money(Number(l.costBase)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {detail.photos.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {detail.photos.map((p) => (
                  <Image key={p.id} src={`/api/photos/${p.id}/file`} alt="" width={80} height={80} unoptimized className="h-20 w-20 rounded object-cover" />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {error && !runner && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!error && !runner && notice && <p className="text-sm text-green-600 dark:text-green-400">{notice}</p>}
    </div>
  );
}
