"use client";

import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { Fragment, useEffect, useMemo, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { displayName, errorMessage, formatDate } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/currency";
import { factorMustBeInteger } from "@/lib/units";
import { stemCountFromTitle } from "@/lib/ai/recipe-suggest";
import type { Unit } from "@prisma/client";
import type {
  ItemDTO,
  ProductDTO,
  ProductVariantDTO,
  ShopCatalogEntry,
  StockRow,
} from "@/lib/types";

const input =
  "rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const label = "block text-sm font-medium text-zinc-700 dark:text-zinc-300";
const btnPrimary =
  "rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300";
const btnGhost =
  "rounded-full border border-zinc-300 px-6 py-2 text-sm text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";

type ProductRow = ProductDTO & { variants: (ProductVariantDTO & { recipeCost: number | null; margin: number | null; marginPct: number | null; needsRecipe: boolean })[] };
type DraftLine = { itemId: number; quantity: string; confidence?: number; newItemName?: string; newCategory?: "FLOWER" | "SUPPLY" };

// Where a unit cost comes from (per item, from /api/stock) — lets the UI
// trace a wrong price back to the purchase order that caused it.
type CostInfo = {
  avg: number | null;
  count: number;
  lastDate: string | null;
  supplierName: string | null;
  supplierNameEn: string | null;
};

// AI confidence below this marks the row for double-checking.
const AI_LOW_CONFIDENCE = 0.6;

type SuggestResponse = {
  rows: { itemId: number; rawItemName: string; quantity: string; confidence: number; category: "FLOWER" | "SUPPLY" }[];
  expectedStems: number | null;
  stemsTotal: number;
  stemsMatch: boolean;
  provider: string;
};

type SyncResult = {
  updated: number;
  imported: number;
  archived: number;
  lastSyncedAt: string | null;
  newOnWebsite: ShopCatalogEntry[];
};

type EditTarget =
  | { kind: "new" }
  | { kind: "product"; id: number }
  | { kind: "recipe"; productId: number; variantId: number };

export default function ProductsBrowser({ baseCurrency }: { baseCurrency: string }) {
  const t = useTranslations("products");
  const tu = useTranslations("units");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();
  const money = (v: number) => formatMoney(v, baseCurrency as Currency, locale);

  const [rows, setRows] = useState<ProductRow[]>([]);
  const [items, setItems] = useState<ItemDTO[]>([]);
  const [costByItem, setCostByItem] = useState<Record<number, CostInfo>>({});
  const [expandedVariants, setExpandedVariants] = useState<Set<number>>(new Set());
  const [newOnWebsite, setNewOnWebsite] = useState<ShopCatalogEntry[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "NEEDS_RECIPE" | "ARCHIVED">("ALL");

  // sync state
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);

  // catalog selection modal
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalog, setCatalog] = useState<ShopCatalogEntry[] | null>(null);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());

  // form state (see EditTarget)
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [form, setForm] = useState<{
    nameZh: string;
    nameEn: string;
    defaultPrice: string;
    photoId: number | null;
    photoUrl: string | null;
    isActive: boolean;
    lines: DraftLine[];
  }>({ nameZh: "", nameEn: "", defaultPrice: "", photoId: null, photoUrl: null, isActive: true, lines: [] });
  const [saving, setSaving] = useState(false);

  // Recipe-editor context: which product/variant is being edited, so the
  // form can show the website image, bilingual name, description and let
  // the owner copy a recipe from a sibling variant.
  const [recipeCtx, setRecipeCtx] = useState<ProductRow | null>(null);
  const [copyFrom, setCopyFrom] = useState("");
  const [lightbox, setLightbox] = useState<string | null>(null);

  // AI recipe draft (nothing saves until the owner presses Save).
  const [aiThinking, setAiThinking] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ products: ProductRow[]; newOnWebsite: ShopCatalogEntry[]; lastSyncedAt: string | null }>("/api/products"),
      apiFetch<{ items: ItemDTO[] }>("/api/items"),
      apiFetch<{ rows: StockRow[] }>("/api/stock"),
    ])
      .then(([p, i, s]) => {
        setRows(p.products);
        setNewOnWebsite(p.newOnWebsite);
        setLastSyncedAt(p.lastSyncedAt);
        setItems(i.items.filter((it) => it.isActive));
        const map: Record<number, CostInfo> = {};
        for (const row of s.rows) {
          map[row.itemId] = {
            avg: row.avgCost,
            count: row.purchaseCount,
            lastDate: row.lastPurchaseDate,
            supplierName: row.lastSupplierName,
            supplierNameEn: row.lastSupplierNameEn,
          };
        }
        setCostByItem(map);
        setError(null);
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => setLoading(false));
  }, [te, reloadKey]);

  function needsRecipeProduct(p: ProductRow) {
    return p.variants.some((v) => v.isActive && v.needsRecipe);
  }

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((p) => {
      if (statusFilter === "ACTIVE" && !p.isActive) return false;
      if (statusFilter === "ARCHIVED" && p.isActive) return false;
      if (statusFilter === "NEEDS_RECIPE" && !(p.isActive && needsRecipeProduct(p))) return false;
      if (!q) return true;
      const hay = `${p.nameZh ?? ""} ${p.nameEn ?? ""} ${p.variants.map((v) => v.title).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [rows, search, statusFilter]);

  const needsRecipeCount = useMemo(() => rows.filter((p) => p.isActive && needsRecipeProduct(p)).length, [rows]);

  function showError(err: unknown) {
    const e = err as ApiClientError;
    setError(errorMessage(te, e.code, e.params?.url ? { url: e.params.url } : undefined));
  }

  // ---------- sync ----------
  async function runSync(ids?: string[]) {
    setError(null);
    setSyncing(true);
    try {
      const res = await apiFetch<SyncResult>("/api/products/sync", {
        method: "POST",
        body: JSON.stringify(ids ? { ids } : {}),
      });
      setSyncResult(res);
      setLastSyncedAt(res.lastSyncedAt ?? lastSyncedAt);
      setCatalogOpen(false);
      setCatalog(null);
      setChecked(new Set());
      setReloadKey((k) => k + 1);
    } catch (err) {
      showError(err);
    } finally {
      setSyncing(false);
    }
  }

  async function openCatalog() {
    setError(null);
    setCatalogOpen(true);
    setCatalog(null);
    setChecked(new Set());
    try {
      const res = await apiFetch<{ catalog: ShopCatalogEntry[] }>("/api/shop/catalog");
      setCatalog(res.catalog);
    } catch (err) {
      showError(err);
      setCatalogOpen(false);
    }
  }

  async function dismiss(shopifyId: string) {
    try {
      await apiFetch("/api/shop/dismiss", { method: "POST", body: JSON.stringify({ shopifyId }) });
      setNewOnWebsite((list) => list.filter((e) => e.shopifyId !== shopifyId));
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  // ---------- forms ----------
  function closeEditor() {
    setEditing(null);
    setRecipeCtx(null);
    setCopyFrom("");
  }

  function startCreate() {
    setForm({ nameZh: "", nameEn: "", defaultPrice: "", photoId: null, photoUrl: null, isActive: true, lines: [] });
    setRecipeCtx(null);
    setCopyFrom("");
    setEditing({ kind: "new" });
  }

  async function startEditProduct(p: ProductRow) {
    try {
      const { product } = await apiFetch<{ product: ProductDTO }>(`/api/products/${p.id}`);
      const standard = product.variants.find((v) => v.title === "Standard") ?? product.variants[0];
      setForm({
        nameZh: product.nameZh ?? "",
        nameEn: product.nameEn ?? "",
        defaultPrice: String(standard?.price ?? product.defaultPrice),
        photoId: product.photo?.id ?? null,
        photoUrl: product.photo?.url ?? null,
        isActive: product.isActive,
        lines: (standard?.lines ?? []).map((l) => ({ itemId: l.itemId, quantity: String(l.quantity) })),
      });
      setRecipeCtx(null);
      setCopyFrom("");
      setEditing({ kind: "product", id: p.id });
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  function startEditRecipe(p: ProductRow, v: ProductVariantDTO) {
    setForm({
      nameZh: p.nameZh ?? "",
      nameEn: p.nameEn ?? "",
      defaultPrice: String(v.price),
      photoId: null,
      photoUrl: null,
      isActive: true,
      lines: v.lines.map((l) => ({ itemId: l.itemId, quantity: String(l.quantity) })),
    });
    setRecipeCtx(p);
    setCopyFrom("");
    setEditing({ kind: "recipe", productId: p.id, variantId: v.id });
  }

  function copySiblingRecipe() {
    const sibling = recipeCtx?.variants.find((x) => String(x.id) === copyFrom);
    if (!sibling) return;
    setForm((f) => ({ ...f, lines: sibling.lines.map((l) => ({ itemId: l.itemId, quantity: String(l.quantity) })) }));
    setCopyFrom("");
  }

  // AI draft: pre-fills the editor rows only — the same Save button (and the
  // same /api/variants/[id]/recipe PUT) as a hand-typed recipe.
  async function suggestRecipe() {
    if (editing?.kind !== "recipe") return;
    setError(null);
    setAiThinking(true);
    try {
      const res = await apiFetch<SuggestResponse>(`/api/variants/${editing.variantId}/suggest-recipe`, { method: "POST" });
      setForm((f) => ({
        ...f,
        lines: res.rows.map((r) => ({
          itemId: r.itemId,
          quantity: r.quantity,
          confidence: r.confidence,
          ...(r.itemId === 0 ? { newItemName: r.rawItemName, newCategory: r.category } : {}),
        })),
      }));
    } catch (err) {
      showError(err);
    } finally {
      setAiThinking(false);
    }
  }

  function setLine(idx: number, patch: Partial<DraftLine>) {
    setForm((f) => ({ ...f, lines: f.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)) }));
  }

  // Live recipe cost preview: each line priced with the item's current
  // average cost (missing purchases show as unknown).
  const preview = useMemo(() => {
    let cost = 0;
    let unknown = false;
    for (const l of form.lines) {
      const info = costByItem[l.itemId];
      const qty = Number(l.quantity) || 0;
      if (info?.avg == null) unknown = true;
      else cost += info.avg * qty;
    }
    const price = Number(form.defaultPrice) || 0;
    const profit = price - cost;
    return { cost, unknown, profit, marginPct: price > 0 ? (profit / price) * 100 : null };
  }, [form.lines, form.defaultPrice, costByItem]);

  // "average of 2 purchases, last bought Oct 29, 2026 from …" for one item
  function provenanceOf(info: CostInfo | undefined): string | null {
    if (!info || info.avg == null || info.count === 0) return null;
    return t("costProvenance", {
      count: info.count,
      date: info.lastDate ? formatDate(info.lastDate, locale) : "—",
      supplier: displayName(locale, { name: info.supplierName, nameEn: info.supplierNameEn }) || "—",
    });
  }

  function toggleExpand(variantId: number) {
    setExpandedVariants((prev) => {
      const next = new Set(prev);
      if (next.has(variantId)) next.delete(variantId);
      else next.add(variantId);
      return next;
    });
  }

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
      if (editing?.kind === "recipe") {
        await apiFetch(`/api/variants/${editing.variantId}/recipe`, {
          method: "PUT",
          body: JSON.stringify({
            lines: form.lines.map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) })),
          }),
        });
      } else if (editing?.kind === "new") {
        await apiFetch("/api/products", {
          method: "POST",
          body: JSON.stringify({
            nameZh: form.nameZh || null,
            nameEn: form.nameEn || null,
            defaultPrice: Number(form.defaultPrice) || 0,
            photoId: form.photoId,
            isActive: form.isActive,
            lines: form.lines.map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) })),
          }),
        });
      } else if (editing?.kind === "product") {
        await apiFetch(`/api/products/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify({
            nameZh: form.nameZh || null,
            nameEn: form.nameEn || null,
            defaultPrice: Number(form.defaultPrice) || 0,
            photoId: form.photoId,
            isActive: form.isActive,
            lines: form.lines.map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) })),
          }),
        });
      }
      closeEditor();
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
      setSaving(false);
    }
  }

  async function toggleActive(p: ProductRow) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/products/${p.id}`, {
        method: "PUT",
        body: JSON.stringify({ isActive: !p.isActive }),
      });
      setNotice(p.isActive ? t("productArchived") : t("productRestored"));
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  const editingOpen = editing != null;  const formTitle =
    editing?.kind === "recipe"
      ? t("editRecipeTitle")
      : editing?.kind === "new"
        ? t("newProduct")
        : t("editProductTitle");

  function statusBadge(p: ProductRow) {
    if (!p.isActive) return <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-xs text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300">{t("statusArchived")}</span>;
    if (needsRecipeProduct(p))
      return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">{t("statusNeedsRecipe")}</span>;
    return <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-700 dark:bg-green-900/40 dark:text-green-300">{t("statusActive")}</span>;
  }

  const formEnabled =
    (editing?.kind === "recipe" || editing?.kind === "new") &&
    form.lines.length > 0 &&
    form.lines.every((l) => l.itemId > 0);

  // Derived recipe-editor context (only when editing a variant recipe).
  const recipeImg =
    editing?.kind === "recipe" && recipeCtx ? (recipeCtx.imageUrl ?? recipeCtx.photo?.url ?? null) : null;
  const recipeVariant =
    editing?.kind === "recipe" && recipeCtx ? (recipeCtx.variants.find((x) => x.id === editing.variantId) ?? null) : null;
  const recipeSiblings =
    editing?.kind === "recipe" && recipeCtx
      ? recipeCtx.variants.filter((x) => x.id !== editing.variantId && x.lines.length > 0)
      : [];

  // Stem-count cross-check (live, non-blocking): when the variant title
  // names a count ("Small — 20 stems", "9+1"), the suggested/matched FLOWER
  // lines should add up to it.
  const stemWarning = useMemo(() => {
    if (editing?.kind !== "recipe" || !recipeVariant) return null;
    const expected = stemCountFromTitle(recipeVariant.title);
    if (expected == null || form.lines.length === 0) return null;
    const total = form.lines.reduce((sum, l) => {
      const item = items.find((it) => it.id === l.itemId);
      const isFlower = item ? item.category === "FLOWER" : l.newCategory === "FLOWER";
      return isFlower ? sum + (Number(l.quantity) || 0) : sum;
    }, 0);
    return Math.abs(total - expected) < 0.001 ? null : { expected, actual: total };
  }, [editing, recipeVariant, form.lines, items]);

  return (
    <div className="mt-6">
      {!editingOpen && (
        <div className="z-20 bg-zinc-50 py-2 dark:bg-black md:sticky md:top-[8rem]">
          <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              className={`${input} w-56`}
              placeholder={t("search")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select className={input} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
              <option value="ALL">{t("filterAll")}</option>
              <option value="ACTIVE">{t("filterActive")}</option>
              <option value="NEEDS_RECIPE">{t("filterNeedsRecipe", { count: needsRecipeCount })}</option>
              <option value="ARCHIVED">{t("filterArchived")}</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button className={btnPrimary} disabled={syncing} onClick={openCatalog}>
              {syncing ? t("syncing") : t("syncFromWebsite")}
            </button>
            <button className={btnGhost} onClick={startCreate}>
              {t("newProduct")}
            </button>
          </div>
          </div>
        </div>
      )}

      {/* sync result + last sync time */}
      {!editingOpen && (syncResult || lastSyncedAt) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-zinc-50 px-4 py-2 text-sm text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
          {syncResult && (
            <span>
              {t("syncResult", {
                updated: syncResult.updated,
                imported: syncResult.imported,
                archived: syncResult.archived,
              })}
            </span>
          )}
          {lastSyncedAt && (
            <span className="text-zinc-400">
              {t("lastSync")}: {formatDate(lastSyncedAt, locale)}
            </span>
          )}
        </div>
      )}

      {/* new on website */}
      {!editingOpen && newOnWebsite.length > 0 && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/40">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200">{t("newOnWebsite")}</h3>
            <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-medium text-white">{newOnWebsite.length}</span>
          </div>
          <ul className="mt-3 space-y-2">
            {newOnWebsite.map((entry) => (
              <li key={entry.shopifyId} className="flex flex-wrap items-center gap-3">
                {entry.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={entry.imageUrl} alt="" className="h-10 w-10 rounded object-cover" />
                ) : (
                  <span className="flex h-10 w-10 items-center justify-center rounded bg-amber-100 text-xs text-amber-400 dark:bg-amber-900">🌸</span>
                )}
                <span className="min-w-40 flex-1 text-sm font-medium text-amber-900 dark:text-amber-100">
                  {entry.nameEn ?? entry.nameZh ?? entry.handle}
                  {entry.nameZh && entry.nameEn ? ` · ${entry.nameZh}` : ""}
                </span>
                <span className="text-xs text-amber-700 dark:text-amber-300">
                  {entry.variants.map((v) => `${v.title} ${money(v.price)}`).join(" · ")}
                </span>
                <button className="text-sm font-medium text-amber-900 underline hover:no-underline dark:text-amber-200" disabled={syncing} onClick={() => runSync([entry.shopifyId])}>
                  {t("importOne")}
                </button>
                <button className="text-sm text-zinc-500 hover:underline dark:text-zinc-400" onClick={() => dismiss(entry.shopifyId)}>
                  {t("dismiss")}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* product / recipe form */}
      {editingOpen && (
        <form onSubmit={save} className="mt-4 rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{formTitle}</h3>
          {editing.kind !== "recipe" && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
          )}
          {editing.kind === "recipe" && recipeCtx && (
            <div className="mt-4 flex flex-wrap items-start gap-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <button
                type="button"
                disabled={!recipeImg}
                onClick={() => recipeImg && setLightbox(recipeImg)}
                className="shrink-0 disabled:cursor-default"
                title={recipeImg ? t("enlargeImage") : undefined}
              >
                {recipeImg ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={recipeImg} alt="" className="h-20 w-20 rounded-lg object-cover" />
                ) : (
                  <span className="flex h-20 w-20 items-center justify-center rounded-lg bg-zinc-200 text-2xl text-zinc-400 dark:bg-zinc-800">🌸</span>
                )}
              </button>
              <div className="min-w-52 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                    {recipeCtx.nameEn ?? recipeCtx.nameZh ?? ""}
                  </span>
                  {recipeCtx.nameEn && recipeCtx.nameZh && (
                    <span className="text-sm text-zinc-500 dark:text-zinc-400">· {recipeCtx.nameZh}</span>
                  )}
                  {recipeVariant && (
                    <>
                      <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200">
                        {recipeVariant.title}
                      </span>
                      <span className="text-sm font-medium tabular-nums text-zinc-900 dark:text-zinc-50">{money(recipeVariant.price)}</span>
                    </>
                  )}
                </div>
                {recipeCtx.description && (
                  <details className="mt-1">
                    <summary className="cursor-pointer select-none text-xs text-blue-600 hover:underline dark:text-blue-400">
                      {t("websiteDescription")}
                    </summary>
                    <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-line text-xs text-zinc-600 dark:text-zinc-300">
                      {recipeCtx.description}
                    </p>
                  </details>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  {recipeCtx.productUrl && (
                    <a href={recipeCtx.productUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline dark:text-blue-400">
                      {t("viewOnWebsite")}
                    </a>
                  )}
                  <span className="text-zinc-500 dark:text-zinc-400">{t("sizeGuideHint")}</span>
                </div>
              </div>
              {recipeSiblings.length > 0 && (
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label className={label}>{t("copyFrom")}</label>
                    <select className={`${input} mt-1`} value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
                      <option value="">{t("copyFromNone")}</option>
                      {recipeSiblings.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.title} ({s.lines.length})
                        </option>
                      ))}
                    </select>
                  </div>
                  <button type="button" className={btnGhost} disabled={!copyFrom} onClick={copySiblingRecipe}>
                    {t("copyRecipe")}
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <label className={label}>{t("recipe")}</label>
              <p className="mt-1 text-xs text-zinc-400">{t("recipeHint")}</p>
            </div>
            {editing.kind === "recipe" && (
              <button type="button" className={btnGhost} disabled={aiThinking || saving} onClick={suggestRecipe}>
                {aiThinking ? t("aiThinking") : t("aiSuggest")}
              </button>
            )}
          </div>
            <div className="mt-2 space-y-2">
              {form.lines.map((l, idx) => {
                const item = items.find((it) => it.id === l.itemId);
                const whole = item ? factorMustBeInteger(item.baseUnit as Unit) : true;
                const info = costByItem[l.itemId];
                const lineCost = info?.avg != null ? info.avg * (Number(l.quantity) || 0) : null;
                const low = l.confidence != null && l.confidence < AI_LOW_CONFIDENCE;
                return (
                  <div
                    key={idx}
                    className={`flex flex-wrap items-center gap-2 rounded-lg ${
                      l.itemId === 0 || low ? "bg-amber-50 px-2 py-1 dark:bg-amber-950/30" : ""
                    }`}
                  >
                    <select
                      className={`${input} min-w-52`}
                      value={l.itemId}
                      onChange={(e) => setLine(idx, { itemId: Number(e.target.value), newItemName: undefined, newCategory: undefined })}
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
                    <span className="text-sm tabular-nums text-zinc-600 dark:text-zinc-300">
                      {l.quantity} {item ? tu(item.baseUnit as Unit) : ""} ×{" "}
                      <UnitCost
                        avg={info?.avg ?? null}
                        provenance={provenanceOf(info)}
                        money={money}
                        noPriceYet={t("noPriceYet")}
                      />{" "}
                      = {lineCost != null ? money(lineCost) : "—"}
                    </span>
                    {l.itemId === 0 && l.newItemName && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                        {t("aiNewItem", { name: l.newItemName })}
                      </span>
                    )}
                    {low && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                        {t("aiLowConfidence")}
                      </span>
                    )}
                    <button type="button" className="text-sm text-red-600 hover:underline dark:text-red-400" onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, i) => i !== idx) }))}>
                      {tc("remove")}
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, { itemId: 0, quantity: "1" }]}))}
              >
                {t("addLine")}
              </button>
              {stemWarning && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                  {t("aiStemsMismatch", { expected: stemWarning.expected, actual: stemWarning.actual })}
                </p>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span>
                {t("recipeCost")}:{" "}
                <strong className="tabular-nums">
                  {preview.unknown
                    ? preview.cost > 0
                      ? `${money(preview.cost)} (${t("costPartial")})`
                      : t("costUnknown")
                    : money(preview.cost)}
                </strong>
              </span>
              <span>
                {t("grossMargin")}:{" "}
                <strong className="tabular-nums">
                  {preview.unknown || Number(form.defaultPrice) <= 0 ? "—" : money(preview.profit)}
                  {preview.marginPct != null && !preview.unknown ? ` (${preview.marginPct.toFixed(1)}%)` : ""}
                </strong>
              </span>
            </div>

          {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}

          <div className="mt-6 flex gap-3">
            <button
              type="submit"
              disabled={
                saving ||
                !formEnabled ||
                (editing.kind === "new" && !form.nameZh.trim() && !form.nameEn.trim()) ||
                (editing.kind !== "recipe" && !(Number(form.defaultPrice) > 0))
              }
              className={btnPrimary}
            >
              {tc("save")}
            </button>
            <button type="button" onClick={closeEditor} className={btnGhost}>
              {tc("cancel")}
            </button>
          </div>
        </form>
      )}

      {/* catalog selection modal */}
      {catalogOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onClick={() => setCatalogOpen(false)}>
          <div className="w-full max-w-3xl rounded-xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-950" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{t("catalogTitle")}</h3>
              <input
                className={`${input} w-52`}
                placeholder={t("search")}
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
              />
            </div>
            <p className="mt-1 text-xs text-zinc-400">{t("catalogHint")}</p>
            <ul className="mt-4 max-h-96 space-y-2 overflow-y-auto">
              {(catalog ?? []).map((entry) => {
                const q = catalogSearch.trim().toLowerCase();
                const title = entry.nameEn ?? entry.nameZh ?? entry.handle;
                const zh = entry.nameEn && entry.nameZh ? entry.nameZh : "";
                if (q && !`${title} ${zh}`.toLowerCase().includes(q)) return null;
                const tracked = rows.some((p) => p.shopifyId === entry.shopifyId);
                return (
                  <li key={entry.shopifyId} className="flex items-center gap-3 rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
                    <input
                      type="checkbox"
                      disabled={tracked}
                      checked={checked.has(entry.shopifyId)}
                      onChange={(e) =>
                        setChecked((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(entry.shopifyId);
                          else next.delete(entry.shopifyId);
                          return next;
                        })
                      }
                    />
                    {entry.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={entry.imageUrl} alt="" className="h-12 w-12 rounded object-cover" />
                    ) : (
                      <span className="flex h-12 w-12 items-center justify-center rounded bg-zinc-100 text-xs text-zinc-400 dark:bg-zinc-800">🌸</span>
                    )}
                    <div className="flex-1">
                      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{title}{zh ? ` · ${zh}` : ""}</p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {tracked ? t("alreadyTracked") : entry.variants.map((v) => `${v.title} ${money(v.price)}`).join(" · ")}
                      </p>
                    </div>
                    <a href={entry.productUrl} target="_blank" rel="noreferrer" className="text-xs text-blue-600 hover:underline dark:text-blue-400">
                      {t("viewOnWebsite")}
                    </a>
                  </li>
                );
              })}
              {catalog != null && catalog.length === 0 && <li className="py-6 text-center text-sm text-zinc-400">{t("catalogEmpty")}</li>}
              {catalog == null && <li className="py-6 text-center text-sm text-zinc-400">{t("catalogLoading")}</li>}
            </ul>
            {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
            <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
              <button type="button" className={btnGhost} disabled={syncing} onClick={() => runSync()}>
                {syncing ? t("syncing") : t("syncTrackedOnly")}
              </button>
              <button type="button" className={btnGhost} onClick={() => setCatalogOpen(false)}>
                {tc("cancel")}
              </button>
              <button type="button" className={btnPrimary} disabled={syncing || checked.size === 0} onClick={() => runSync([...checked])}>
                {syncing ? t("syncing") : t("importSelected", { count: checked.size })}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* product list */}
      {!editingOpen && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-200 lg:overflow-visible dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("colProduct")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("colVariant")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("colPrice")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("colRecipeCost")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("colMargin")}</th>
                <th className="bg-zinc-50 px-4 py-2 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-900">{t("colActions")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => {
                // expanded recipe-line rows count toward the product cell's rowSpan
                const extraRows = p.variants.reduce(
                  (s, v) => s + (expandedVariants.has(v.id) ? v.lines.length : 0),
                  0
                );
                return (
                  <Fragment key={p.id}>
                    {p.variants.map((v, idx) => (
                      <Fragment key={`${p.id}-${v.id}`}>
                        <tr
                          className={`border-t border-zinc-200 dark:border-zinc-800 ${p.isActive ? "" : "opacity-50"} ${v.isActive ? "" : "line-through"}`}
                        >
                          {idx === 0 && (
                            <td className="px-4 py-2 align-top" rowSpan={p.variants.length + extraRows}>
                              <div className="flex items-start gap-3">
                                {p.imageUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={p.imageUrl} alt="" className="h-9 w-9 rounded object-cover" />
                                ) : p.photo ? (
                                  <Image src={p.photo.url} alt="" width={36} height={36} unoptimized className="h-9 w-9 rounded object-cover" />
                                ) : (
                                  <span className="flex h-9 w-9 items-center justify-center rounded bg-zinc-100 text-xs text-zinc-400 dark:bg-zinc-800">🌸</span>
                                )}
                                <div>
                                  <div className="font-medium">{displayName(locale, p)}</div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                                    {statusBadge(p)}
                                    {p.productUrl && (
                                      <a href={p.productUrl} target="_blank" rel="noreferrer" className="text-xs text-blue-600 hover:underline dark:text-blue-400">
                                        {t("viewOnWebsite")}
                                      </a>
                                    )}
                                  </div>
                                  {/* product-level actions — separate from the per-size recipe buttons */}
                                  <div className="mt-1 flex flex-col items-start gap-1 lg:flex-row lg:gap-3">
                                    {!p.shopifyId && (
                                      <button className="text-xs text-zinc-600 hover:underline dark:text-zinc-300" onClick={() => startEditProduct(p)}>
                                        {tc("edit")}
                                      </button>
                                    )}
                                    <button className="text-xs text-zinc-600 hover:underline dark:text-zinc-300" onClick={() => toggleActive(p)}>
                                      {p.isActive ? tc("deactivate") : tc("activate")}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </td>
                          )}
                          <td className="px-4 py-2 align-top">
                            <div className="flex items-center gap-1">
                              {v.lines.length > 0 && (
                                <button
                                  type="button"
                                  aria-expanded={expandedVariants.has(v.id)}
                                  title={expandedVariants.has(v.id) ? t("collapseLines") : t("expandLines")}
                                  className="px-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                                  onClick={() => toggleExpand(v.id)}
                                >
                                  {expandedVariants.has(v.id) ? "▾" : "▸"}
                                </button>
                              )}
                              <span>{v.title}</span>
                              {!v.isActive && <span className="ml-1 text-xs text-zinc-400">{t("statusArchived")}</span>}
                              {v.isActive && v.needsRecipe && <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">{t("statusNeedsRecipe")}</span>}
                            </div>
                          </td>
                          <td className="px-4 py-2 align-top tabular-nums">
                            {money(v.price)}
                            {v.compareAtPrice != null && v.compareAtPrice > v.price && (
                              <span className="ml-2 text-xs text-zinc-400 line-through">{money(v.compareAtPrice)}</span>
                            )}
                          </td>
                          <td className="px-4 py-2 align-top tabular-nums">
                            {v.needsRecipe ? t("needsRecipe") : v.recipeCost == null ? t("costUnknown") : money(v.recipeCost)}
                            {!v.needsRecipe && v.missingItems.length > 0 && (
                              <div className="mt-1 text-xs font-normal text-amber-600 dark:text-amber-400">
                                {t("costIncomplete", {
                                  names: v.missingItems.map((m) => displayName(locale, m)).join(", "),
                                })}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2 align-top tabular-nums">
                            {v.needsRecipe || v.recipeCost == null || v.margin == null || v.marginPct == null
                              ? "—"
                              : `${money(v.margin)} (${v.marginPct.toFixed(1)}%)`}
                          </td>
                          <td className="px-4 py-2 align-top">
                            <button className="text-zinc-600 hover:underline dark:text-zinc-300" onClick={() => startEditRecipe(p, v)}>
                              {t("editRecipe")}
                            </button>
                          </td>
                        </tr>
                        {expandedVariants.has(v.id) &&
                          v.lines.map((l, li) => {
                            const info = costByItem[l.itemId];
                            const lineCost = info?.avg != null ? info.avg * Number(l.quantity) : null;
                            return (
                              <tr key={`${v.id}-line-${li}`} className="border-t border-zinc-100 bg-zinc-50/70 text-xs dark:border-zinc-900 dark:bg-zinc-900/60">
                                <td colSpan={5} className="px-4 py-1.5">
                                  <span className="tabular-nums">
                                    {Number(l.quantity)} {tu(l.item.baseUnit)} ×{" "}
                                    <UnitCost
                                      avg={info?.avg ?? null}
                                      provenance={provenanceOf(info)}
                                      money={money}
                                      noPriceYet={t("noPriceYet")}
                                    />{" "}
                                    = {lineCost != null ? money(lineCost) : "—"} · {displayName(locale, l.item)}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                      </Fragment>
                    ))}
                  </Fragment>
                );
              })}
              {loading && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-zinc-400">
                    {tc("loading")}
                  </td>
                </tr>
              )}
              {visible.length === 0 && !loading && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-zinc-400">
                    {t("noProducts")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {error && !editingOpen && !catalogOpen && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!error && !editingOpen && !catalogOpen && notice && (
        <p className="mt-4 rounded-lg border border-green-300 bg-green-50 px-4 py-2 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300">
          {notice}
        </p>
      )}

      {/* enlarged product image */}
      {lightbox && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setLightbox(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="" className="max-h-[90vh] max-w-full rounded-lg object-contain" />
        </div>
      )}
    </div>
  );
}

// One unit price with its provenance: hover (title) or tap/keyboard (click
// toggle) shows which purchases the average comes from.
function UnitCost({
  avg,
  provenance,
  money,
  noPriceYet,
}: {
  avg: number | null;
  provenance: string | null;
  money: (v: number) => string;
  noPriceYet: string;
}) {
  const [open, setOpen] = useState(false);
  if (avg == null) {
    return <span className="whitespace-nowrap text-amber-600 dark:text-amber-400">{noPriceYet}</span>;
  }
  return (
    <span className="inline-flex flex-col items-start">
      <button
        type="button"
        title={provenance ?? undefined}
        onClick={() => provenance && setOpen((o) => !o)}
        className={provenance ? "underline decoration-dotted underline-offset-2" : ""}
      >
        {money(avg)}
      </button>
      {open && provenance && (
        <span className="max-w-72 text-left text-[11px] font-normal text-zinc-500 dark:text-zinc-400">{provenance}</span>
      )}
    </span>
  );
}
