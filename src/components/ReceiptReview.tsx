"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { errorMessage, displayName } from "@/lib/format";
import { formatMoney, isCurrency, type Currency } from "@/lib/currency";
import { FLOWER_PURCHASE_UNITS, SUPPLY_PURCHASE_UNITS } from "@/lib/units";
import { computeLine, computeOrderTotals, toDecimal } from "@/lib/purchase-math";
import {
  normalizeUnit,
  matchSupplier,
  matchItem,
  findPossibleDuplicate,
} from "@/lib/matching";
import type {
  ItemDTO,
  PurchaseOrderListDTO,
  SupplierDTO,
} from "@/lib/types";
import type { Unit } from "@prisma/client";

// Editable draft produced by extraction; lives only in memory until the
// owner confirms - nothing is booked before that.
export type DraftLine = {
  key: number;
  rawItemName: string;
  rawUnit: string | null;
  unit: string; // normalized canonical unit ("" = unknown)
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  confidence: number | null;
  itemId: number | null;
  factor: string;
  rememberAlias: boolean;
  aliasSaved: boolean;
  creating: boolean;
  newNameZh: string;
  newNameEn: string;
  newCategory: "FLOWER" | "SUPPLY";
  newBaseUnit: string;
};

export type Draft = {
  fileIds: number[];
  images: { id: number; url: string }[];
  supplierRawName: string | null;
  supplierId: number | null;
  orderDate: string;
  currency: string;
  rate: string;
  deliveryFee: string;
  otherFee: string;
  feesNote: string | null;
  note: string | null;
  lines: DraftLine[];
};

const input =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const label = "block text-xs font-medium text-zinc-600 dark:text-zinc-400";

// Builds the in-memory draft from an extraction: matches supplier + items,
// normalizes units, keeps raw text, pre-fills factor from the item default
// (the remembered factor is fetched async once the component mounts).
export function draftFromExtraction(
  extraction: {
    supplierRawName?: string | null;
    orderDate?: string | null;
    currency?: string | null;
    lines: {
      rawItemName: string;
      rawUnit?: string | null;
      quantity?: number | null;
      unitPrice?: number | null;
      lineTotal?: number | null;
      confidence?: number | null;
    }[];
    shippingFee?: number | null;
    otherFee?: number | null;
    feesNote?: string | null;
    note?: string | null;
  },
  images: { id: number; url: string }[],
  suppliers: SupplierDTO[],
  items: ItemDTO[],
  baseCurrency: string,
  today: string,
  nextKey: () => number
): Draft {
  return {
    fileIds: images.map((i) => i.id),
    images,
    supplierRawName: extraction.supplierRawName ?? null,
    supplierId: extraction.supplierRawName
      ? matchSupplier(extraction.supplierRawName, suppliers)
      : null,
    orderDate: extraction.orderDate ?? today,
    currency:
      extraction.currency && isCurrency(extraction.currency)
        ? extraction.currency
        : baseCurrency,
    rate: "1",
    deliveryFee: extraction.shippingFee ? String(extraction.shippingFee) : "",
    otherFee: extraction.otherFee ? String(extraction.otherFee) : "",
    feesNote: extraction.feesNote ?? null,
    note: extraction.note ?? null,
    lines: extraction.lines.map((l) => {
      const itemId = matchItem(l.rawItemName, items);
      const item = items.find((i) => i.id === itemId) ?? null;
      const unit =
        (l.rawUnit ? normalizeUnit(l.rawUnit) : null) ??
        item?.defaultPurchaseUnit ??
        item?.baseUnit;
      return {
        key: nextKey(),
        rawItemName: l.rawItemName,
        rawUnit: l.rawUnit ?? null,
        unit: unit ?? "",
        quantity: l.quantity != null ? String(l.quantity) : "",
        unitPrice: l.unitPrice != null ? String(l.unitPrice) : "",
        lineTotal: l.lineTotal != null ? String(l.lineTotal) : "",
        confidence: l.confidence ?? null,
        itemId,
        factor: item?.defaultConversionFactor
          ? String(Number(item.defaultConversionFactor))
          : "",
        rememberAlias: false,
        aliasSaved: false,
        creating: false,
        newNameZh: "",
        newNameEn: "",
        newCategory: "FLOWER",
        newBaseUnit: "",
      };
    }),
  };
}

type LineStatus =
  | "ok"
  | "unmatchedItem"
  | "missingFactor"
  | "invalidNumber"
  | "lowConfidence";

function StatusBadge({ status }: { status: LineStatus }) {
  const t = useTranslations("scan");
  const cls =
    status === "ok"
      ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
      : status === "lowConfidence"
        ? "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300"
        : "border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300";
  return (
    <span
      className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${cls}`}
    >
      {t(`badge_${status}`)}
    </span>
  );
}

export default function ReceiptReview({
  drafts,
  setDrafts,
  baseCurrency,
  mock,
}: {
  drafts: Draft[];
  setDrafts: React.Dispatch<React.SetStateAction<Draft[]>>;
  baseCurrency: string;
  mock: boolean;
}) {
  const t = useTranslations("scan");
  const tp = useTranslations("purchases");
  const tu = useTranslations("units");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();
  const router = useRouter();

  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);
  const [items, setItems] = useState<ItemDTO[]>([]);
  const [recentOrders, setRecentOrders] = useState<PurchaseOrderListDTO[]>([]);
  const [tab, setTab] = useState(0);
  const [imgIdx, setImgIdx] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [factorTick, setFactorTick] = useState(0);

  useEffect(() => {
    Promise.all([
      apiFetch<{ suppliers: SupplierDTO[] }>("/api/suppliers"),
      apiFetch<{ items: ItemDTO[] }>("/api/items?includeInactive=1"),
      apiFetch<{ orders: PurchaseOrderListDTO[] }>("/api/purchase-orders"),
    ])
      .then(([s, i, o]) => {
        setSuppliers(s.suppliers);
        setItems(i.items);
        setRecentOrders(o.orders);
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const draft = drafts[tab] ?? drafts[0];

  // Remembered factor beats the item default - fetch it once per line with
  // a known supplier/item/unit and an empty factor.
  useEffect(() => {
    if (suppliers.length === 0 || items.length === 0) return;
    let cancelled = false;
    for (const d of drafts) {
      for (const l of d.lines) {
        if (!l.itemId || !l.unit || l.factor) continue;
        apiFetch<{ factor: string | null }>(
          `/api/conversion-factors?itemId=${l.itemId}&supplierId=${d.supplierId ?? 0}&unit=${encodeURIComponent(l.unit)}`
        )
          .then((res) => {
            if (cancelled || !res.factor) return;
            setDrafts((prev) =>
              prev.map((dd) =>
                dd === d
                  ? {
                      ...dd,
                      lines: dd.lines.map((ll) =>
                        ll.key === l.key && !ll.factor
                          ? { ...ll, factor: String(Number(res.factor)) }
                          : ll
                      ),
                    }
                  : dd
              )
            );
          })
          .catch(() => undefined);
      }
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suppliers, items, factorTick]);

  function patchDraft(index: number, patch: Partial<Draft>) {
    setDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  }

  function patchLine(draftIndex: number, key: number, patch: Partial<DraftLine>) {
    setDrafts(
      (prev) =>
        prev.map((d, i) =>
          i === draftIndex
            ? { ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }
            : d
        )
    );
  }

  function unitsFor(item: ItemDTO | null): string[] {
    if (!item) return [];
    return item.category === "FLOWER" ? [...FLOWER_PURCHASE_UNITS] : [...SUPPLY_PURCHASE_UNITS];
  }

  // Remembered factor for (supplier, item, unit) - refills the factor field.
  function prefillFactor(draftIndex: number, lineKey: number, itemId: number, unit: string) {
    if (!draft?.supplierId || !unit) return;
    apiFetch<{ factor: string | null }>(
      `/api/conversion-factors?itemId=${itemId}&supplierId=${draft.supplierId}&unit=${encodeURIComponent(unit)}`
    )
      .then((res) => {
        const fallback = items.find((i) => i.id === itemId)?.defaultConversionFactor;
        const factor = res.factor ?? (fallback ? String(Number(fallback)) : "");
        patchLine(draftIndex, lineKey, { factor });
        setFactorTick((k) => k + 1);
      })
      .catch(() => undefined);
  }

  function onLineItemPick(draftIndex: number, line: DraftLine, item: ItemDTO) {
    const unit = line.unit || item.defaultPurchaseUnit || unitsFor(item)[0] || "";
    const doPick = () => {
      patchLine(draftIndex, line.key, {
        itemId: item.id,
        unit,
        rememberAlias: false,
        factor: item.defaultConversionFactor
          ? String(Number(item.defaultConversionFactor))
          : "",
      });
      if (unit) prefillFactor(draftIndex, line.key, item.id, unit);
    };
    if (line.rememberAlias && line.rawItemName) {
      apiFetch(`/api/items/${item.id}/aliases`, {
        method: "POST",
        body: JSON.stringify({ alias: line.rawItemName }),
      })
        .then(() =>
          apiFetch<{ items: ItemDTO[] }>("/api/items?includeInactive=1").then((res) => {
            setItems(res.items);
            patchLine(draftIndex, line.key, { aliasSaved: true });
          })
        )
        .catch(() => doPick());
    } else {
      doPick();
    }
  }

  async function quickCreateItem(draftIndex: number, line: DraftLine) {
    setError(null);
    try {
      const created = await apiFetch<{ item: ItemDTO }>("/api/items", {
        method: "POST",
        body: JSON.stringify({
          nameZh: line.newNameZh || null,
          nameEn: line.newNameEn || null,
          category: line.newCategory,
          baseUnit: line.newBaseUnit,
          isActive: true,
        }),
      });
      if (line.rememberAlias && line.rawItemName) {
        await apiFetch(`/api/items/${created.item.id}/aliases`, {
          method: "POST",
          body: JSON.stringify({ alias: line.rawItemName }),
        }).catch(() => undefined);
      }
      const res = await apiFetch<{ items: ItemDTO[] }>("/api/items?includeInactive=1");
      setItems(res.items);
      const createdFull = res.items.find((i) => i.id === created.item.id) ?? created.item;
      onLineItemPick(draftIndex, { ...line, rememberAlias: false }, createdFull);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    }
  }

  // per-line previews + statuses (same pure math as manual entry)
  const previews = useMemo(() => {
    if (!draft) return [];
    return draft.lines.map((l) => {
      const item = items.find((i) => i.id === l.itemId) ?? null;
      const lowConfidence = (l.confidence ?? 1) < 0.7;
      if (!item)
        return { ok: false as const, status: "unmatchedItem" as LineStatus, lowConfidence };
      const r = computeLine(
        {
          quantity: l.quantity,
          purchaseUnit: l.unit as Unit,
          conversionFactor: l.factor || null,
          unitPrice: l.unitPrice || null,
          lineTotal: l.lineTotal || null,
        },
        { baseUnit: item.baseUnit as Unit, exchangeRateToBase: draft.rate }
      );
      if (!r.ok)
        return {
          ok: false as const,
          status: (r.code === "MISSING_FACTOR" ? "missingFactor" : "invalidNumber") as LineStatus,
          lowConfidence,
        };
      return { ok: true as const, status: "ok" as LineStatus, lowConfidence, line: r.line, item };
    });
  }, [draft, items]);

  const totals = useMemo(() => {
    if (!draft) return null;
    const ok = previews.filter((p) => p.ok);
    if (ok.length === 0) return null;
    const rateD = toDecimal(draft.rate);
    if (!rateD || rateD.lte(0)) return null;
    return computeOrderTotals({
      lines: ok.flatMap((p) => (p.ok ? [{ lineTotal: p.line.lineTotal }] : [])),
      deliveryFee: draft.deliveryFee || 0,
      otherFee: draft.otherFee || 0,
      exchangeRateToBase: rateD,
    });
  }, [draft, previews]);

  const duplicate = useMemo(() => {
    if (!draft || !totals) return null;
    return findPossibleDuplicate(recentOrders, {
      supplierId: draft.supplierId,
      orderDate: draft.orderDate,
      totalBase: Number(totals.totalBase),
    });
  }, [draft, totals, recentOrders]);

  const allValid = !!draft && draft.lines.length > 0 && previews.every((p) => p.ok);

  async function confirm() {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{ order: { id: number } }>("/api/receipts/confirm", {
        method: "POST",
        body: JSON.stringify({
          order: {
            supplierId: draft.supplierId,
            orderDate: draft.orderDate,
            currency: draft.currency,
            exchangeRateToBase: draft.currency === baseCurrency ? 1 : draft.rate,
            deliveryFee: draft.deliveryFee || 0,
            otherFee: draft.otherFee || 0,
            feesNote: draft.feesNote,
            note: draft.note,
            lines: draft.lines.map((l) => ({
              itemId: l.itemId,
              rawItemName: l.rawItemName || null,
              rawUnit: l.rawUnit,
              quantity: l.quantity,
              purchaseUnit: l.unit,
              conversionFactor: l.factor || null,
              unitPrice: l.unitPrice || null,
              lineTotal: l.lineTotal || null,
            })),
          },
          receiptFileIds: draft.fileIds,
        }),
      });
      router.push(`/purchases/${res.order.id}`);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code, (err as ApiClientError).params));
      setSaving(false);
    }
  }

  if (!draft) return null;
  const currency = draft.currency as Currency;

  return (
    <div className="mt-6">
      {mock && (
        <p className="inline-block rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
          {t("demoBadge")}
        </p>
      )}

      {drafts.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {drafts.map((d, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setTab(i)}
              className={
                i === tab
                  ? "rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "rounded-full border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              }
            >
              {t("receiptN", { n: i + 1 })} · {d.lines.length}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {/* left: the receipt image(s) */}
        <div className="lg:sticky lg:top-4 lg:self-start">
          <div
            className={`overflow-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950 ${
              zoom ? "max-h-[85vh]" : "max-h-[60vh]"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={draft.images[Math.min(imgIdx, draft.images.length - 1)]?.url}
              alt={t("imageAlt")}
              className={zoom ? "w-full" : "mx-auto max-h-[60vh] w-auto object-contain"}
            />
          </div>
          {draft.images.length > 1 && (
            <div className="mt-2 flex gap-2 overflow-x-auto">
              {draft.images.map((im, i) => (
                <button
                  key={im.id}
                  type="button"
                  onClick={() => setImgIdx(i)}
                  className={`shrink-0 overflow-hidden rounded-lg border-2 ${
                    i === Math.min(imgIdx, draft.images.length - 1)
                      ? "border-zinc-900 dark:border-zinc-100"
                      : "border-transparent opacity-70"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={im.url} alt={`p${i + 1}`} className="h-14 w-14 object-cover" />
                </button>
              ))}
            </div>
          )}
          <div className="mt-2 flex gap-2 text-sm">
            <button
              type="button"
              onClick={() => setZoom(!zoom)}
              className="rounded-lg border border-zinc-300 px-3 py-1.5 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              {zoom ? t("zoomOut") : t("zoomIn")}
            </button>
            {draft.images[Math.min(imgIdx, draft.images.length - 1)] && (
              <a
                href={draft.images[Math.min(imgIdx, draft.images.length - 1)].url}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-zinc-300 px-3 py-1.5 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                {t("openFull")}
              </a>
            )}
          </div>
        </div>

        {/* right: editable draft */}
        <div className="min-w-0 space-y-4">
          {/* order fields */}
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className={label}>
                  {tp("supplier")} *
                  {draft.supplierRawName && (
                    <span className="ml-1 font-normal text-zinc-400">({draft.supplierRawName})</span>
                  )}
                </label>
                <select
                  className={input}
                  value={draft.supplierId ?? ""}
                  onChange={(e) => patchDraft(tab, { supplierId: Number(e.target.value) || null })}
                >
                  <option value="">
                    {draft.supplierRawName ? t("supplierNoMatch") : "—"}
                  </option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {displayName(locale, s)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={label}>{tp("orderDate")} *</label>
                <input
                  type="date"
                  className={input}
                  value={draft.orderDate}
                  onChange={(e) => patchDraft(tab, { orderDate: e.target.value })}
                />
              </div>
              <div>
                <label className={label}>{tp("currency")}</label>
                <select
                  className={input}
                  value={draft.currency}
                  onChange={(e) =>
                    patchDraft(tab, {
                      currency: e.target.value,
                      rate: e.target.value === baseCurrency ? "1" : draft.rate,
                    })
                  }
                >
                  <option value="USD">USD ($)</option>
                  <option value="CNY">CNY (¥)</option>
                </select>
              </div>
              {draft.currency !== baseCurrency && (
                <div>
                  <label className={label}>
                    {tp("exchangeRate", { currency: draft.currency, base: baseCurrency })} *
                  </label>
                  <input
                    className={input}
                    type="number"
                    step="0.000001"
                    min="0"
                    value={draft.rate}
                    onChange={(e) => patchDraft(tab, { rate: e.target.value })}
                  />
                </div>
              )}
              <div>
                <label className={label}>{tp("deliveryFee")}</label>
                <input
                  className={input}
                  type="number"
                  step="0.01"
                  min="0"
                  value={draft.deliveryFee}
                  onChange={(e) => patchDraft(tab, { deliveryFee: e.target.value })}
                />
              </div>
              <div>
                <label className={label}>{tp("otherFee")}</label>
                <input
                  className={input}
                  type="number"
                  step="0.01"
                  min="0"
                  value={draft.otherFee}
                  onChange={(e) => patchDraft(tab, { otherFee: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={label}>{tp("feesNote")}</label>
                <input
                  className={input}
                  value={draft.feesNote ?? ""}
                  onChange={(e) => patchDraft(tab, { feesNote: e.target.value || null })}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={label}>{tp("note")}</label>
                <input
                  className={input}
                  value={draft.note ?? ""}
                  onChange={(e) => patchDraft(tab, { note: e.target.value || null })}
                />
              </div>
            </div>
          </div>

          {/* lines */}
          {draft.lines.map((l, li) => {
            const p = previews[li];
            const item = items.find((i) => i.id === l.itemId) ?? null;
            return (
              <div
                key={l.key}
                className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {p && <StatusBadge status={p.status} />}
                  {p?.lowConfidence && <StatusBadge status="lowConfidence" />}
                  {l.confidence != null && (
                    <span className="text-xs text-zinc-400">
                      {t("aiConfidence")}: {Math.round(l.confidence * 100)}%
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  {t("receiptSays", { name: l.rawItemName, unit: l.rawUnit ?? "?" })}
                </p>
                {l.aliasSaved && (
                  <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                    {t("aliasRemembered")}
                  </p>
                )}

                {/* item resolution */}
                <div className="mt-2">
                  {item ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{displayName(locale, item)}</span>
                      <button
                        type="button"
                        onClick={() => patchLine(tab, l.key, { itemId: null, factor: "" })}
                        className="text-xs text-zinc-500 hover:underline"
                      >
                        {t("changeItem")}
                      </button>
                    </div>
                  ) : (
                    <div>
                      <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
                        {t("pickOrCreate")}
                      </p>
                      {(() => {
                        const q = l.rawItemName.trim().toLowerCase();
                        const matches =
                          q === ""
                            ? []
                            : items
                                .filter(
                                  (i) =>
                                    (i.nameZh ?? "").toLowerCase().includes(q) ||
                                    (i.nameEn ?? "").toLowerCase().includes(q) ||
                                    i.aliases.some((a) => a.aliasLower.includes(q))
                                )
                                .slice(0, 5);
                        return (
                          <>
                            {matches.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-2">
                                {matches.map((m) => (
                                  <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => onLineItemPick(tab, l, m)}
                                    className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                                  >
                                    {displayName(locale, m)}
                                  </button>
                                ))}
                              </div>
                            )}
                            {l.rawItemName && (
                              <label className="mt-2 flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                                <input
                                  type="checkbox"
                                  className="h-4 w-4"
                                  checked={l.rememberAlias}
                                  onChange={(e) =>
                                    patchLine(tab, l.key, { rememberAlias: e.target.checked })
                                  }
                                />
                                {t("rememberAlias", { name: l.rawItemName })}
                              </label>
                            )}
                            {!l.creating ? (
                              <button
                                type="button"
                                onClick={() => patchLine(tab, l.key, { creating: true })}
                                className="mt-2 rounded-lg border border-dashed border-zinc-400 px-3 py-1.5 text-xs hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
                              >
                                + {t("quickCreate")}
                              </button>
                            ) : (
                              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                <input
                                  className={input}
                                  placeholder={t("newItemNameZh")}
                                  value={l.newNameZh}
                                  onChange={(e) =>
                                    patchLine(tab, l.key, { newNameZh: e.target.value })
                                  }
                                />
                                <input
                                  className={input}
                                  placeholder={t("newItemNameEn")}
                                  value={l.newNameEn}
                                  onChange={(e) =>
                                    patchLine(tab, l.key, { newNameEn: e.target.value })
                                  }
                                />
                                <select
                                  className={input}
                                  value={l.newCategory}
                                  onChange={(e) =>
                                    patchLine(tab, l.key, {
                                      newCategory: e.target.value as "FLOWER" | "SUPPLY",
                                      newBaseUnit: "",
                                    })
                                  }
                                >
                                  <option value="FLOWER">{t("category_FLOWER")}</option>
                                  <option value="SUPPLY">{t("category_SUPPLY")}</option>
                                </select>
                                <select
                                  className={input}
                                  value={l.newBaseUnit}
                                  onChange={(e) =>
                                    patchLine(tab, l.key, { newBaseUnit: e.target.value })
                                  }
                                >
                                  <option value="">{t("newItemBaseUnit")}</option>
                                  {(l.newCategory === "FLOWER"
                                    ? ["STEM"]
                                    : ["SHEET", "ROLL", "METER", "BLOCK", "PIECE", "PACK", "BOX"]
                                  ).map((u) => (
                                    <option key={u} value={u}>
                                      {tu(u)}
                                    </option>
                                  ))}
                                </select>
                                <div className="flex gap-2 sm:col-span-2">
                                  <button
                                    type="button"
                                    disabled={!l.newBaseUnit || (!l.newNameZh && !l.newNameEn)}
                                    onClick={() => quickCreateItem(tab, l)}
                                    className="rounded-full bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                                  >
                                    {tc("create")}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => patchLine(tab, l.key, { creating: false })}
                                    className="rounded-full border border-zinc-300 px-4 py-1.5 text-xs dark:border-zinc-700"
                                  >
                                    {tc("cancel")}
                                  </button>
                                </div>
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  )}
                </div>

                {/* qty / unit / factor / price or total */}
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className={label}>{tp("lineQuantity")}</label>
                    <input
                      className={input}
                      type="number"
                      step="0.001"
                      min="0"
                      value={l.quantity}
                      onChange={(e) => patchLine(tab, l.key, { quantity: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className={label}>{tp("lineUnit")}</label>
                    <select
                      className={input}
                      value={l.unit}
                      disabled={!item}
                      onChange={(e) => {
                        patchLine(tab, l.key, { unit: e.target.value, factor: "" });
                        if (l.itemId)
                          prefillFactor(tab, l.key, l.itemId, e.target.value);
                      }}
                    >
                      {!item && <option value="">—</option>}
                      {item &&
                        unitsFor(item).map((u) => (
                          <option key={u} value={u}>
                            {tu(u)}
                          </option>
                        ))}
                    </select>
                    {l.rawUnit && item && l.unit && l.rawUnit.trim() !== l.unit && (
                      <p className="mt-1 text-xs text-zinc-400">
                        {t("rawUnitNormalized", { raw: l.rawUnit })}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className={label}>{tp("factor")}</label>
                    {item && l.unit && l.unit !== item.baseUnit ? (
                      <>
                        <input
                          className={input}
                          type="number"
                          step="0.0001"
                          min="0"
                          value={l.factor}
                          onChange={(e) => patchLine(tab, l.key, { factor: e.target.value })}
                        />
                        {l.factor ? (
                          <p className="mt-1 text-xs text-zinc-500">
                            {tp("factorHint", {
                              unit: tu(l.unit),
                              factor: l.factor,
                              baseUnit: tu(item.baseUnit),
                            })}
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                            {tp("factorMissing")}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="py-2 text-xs text-zinc-400">—</p>
                    )}
                  </div>
                  <div>
                    <label className={label}>{tp("linePrice")}</label>
                    <input
                      className={input}
                      type="number"
                      step="0.0001"
                      min="0"
                      value={l.unitPrice}
                      onChange={(e) =>
                        patchLine(tab, l.key, { unitPrice: e.target.value, lineTotal: "" })
                      }
                    />
                    <p className="mt-1 text-center text-xs text-zinc-400">{tp("or")}</p>
                    <input
                      className={input}
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder={tp("lineTotal")}
                      value={l.lineTotal}
                      onChange={(e) =>
                        patchLine(tab, l.key, { lineTotal: e.target.value, unitPrice: "" })
                      }
                    />
                  </div>
                </div>
                {p?.ok && (
                  <p className="mt-2 text-xs text-zinc-500">
                    {Number(p.line.baseQuantity)} {tu(item?.baseUnit ?? "")} ·{" "}
                    {tp("lineCostPerStem", { unit: tu(item?.baseUnit ?? "") })}{" "}
                    {formatMoney(Number(p.line.costPerBaseUnit), currency, locale)}
                    {draft.currency !== baseCurrency && (
                      <span className="ml-1">
                        ({formatMoney(Number(p.line.costPerBaseUnitBase), baseCurrency as Currency, locale)})
                      </span>
                    )}
                  </p>
                )}
              </div>
            );
          })}

          {/* summary + confirm */}
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
            {totals && (
              <div className="text-sm">
                <div className="flex justify-between">
                  <span>{tp("subtotal")}</span>
                  <span>
                    {formatMoney(Number(totals.subtotal), currency, locale)}
                    {draft.currency !== baseCurrency && (
                      <span className="ml-2 text-zinc-500">
                        ({formatMoney(Number(totals.subtotalBase), baseCurrency as Currency, locale)})
                      </span>
                    )}
                  </span>
                </div>
                <div className="mt-1 flex justify-between font-semibold">
                  <span>{tp("total")}</span>
                  <span>{formatMoney(Number(totals.totalBase), baseCurrency as Currency, locale)}</span>
                </div>
              </div>
            )}
            {duplicate && (
              <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
                {t("duplicateWarning")}{" "}
                <Link href={`/purchases/${duplicate.id}`} className="underline">
                  #{duplicate.id} · {duplicate.orderDate}
                </Link>
              </p>
            )}
            {error && (
              <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!allValid || saving}
                onClick={confirm}
                className="rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
              >
                {saving ? tc("loading") : t("confirm")}
              </button>
              <p className="text-xs text-zinc-500">{t("confirmHint")}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
