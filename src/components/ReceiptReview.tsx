"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { errorMessage, displayName, formatDate } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/currency";
import { FLOWER_PURCHASE_UNITS, SUPPLY_PURCHASE_UNITS, factorMustBeInteger } from "@/lib/units";
import { computeLine, toDecimal } from "@/lib/purchase-math";
import {
  suggestItems,
  findPossibleDuplicate,
} from "@/lib/matching";
import {
  draftCheckSummary,
  type Draft,
  type DraftLine,
  type DraftNewSupplier,
} from "@/lib/receipt-draft";
import type {
  ItemDTO,
  PurchaseOrderListDTO,
  SupplierDTO,
} from "@/lib/types";
import type { Unit } from "@prisma/client";

const input =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const label = "block text-xs font-medium text-zinc-600 dark:text-zinc-400";

type LineStatus =
  | "ok"
  | "newItem"
  | "unmatchedItem"
  | "missingFactor"
  | "invalidNumber"
  | "lowConfidence";

function StatusBadge({ status }: { status: LineStatus }) {
  const t = useTranslations("scan");
  const cls =
    status === "ok"
      ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
      : status === "newItem"
        ? "border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300"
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
  const [missingFactorNote, setMissingFactorNote] = useState(false);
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

  // Prefill the official month-start rate for one draft (CNY receipts).
  // Called when drafts load and whenever the currency or purchase month
  // changes. Never overrides a rate the owner typed (rateManual).
  function prefillRate(index: number, d: Draft) {
    if (d.currency === baseCurrency) return;
    apiFetch<{ rate: number | null; rateDate: string | null; source: string; warning: string | null }>(
      `/api/fx?currency=${encodeURIComponent(d.currency)}&month=${encodeURIComponent(d.orderDate.slice(0, 7))}`
    )
      .then((res) => {
        setDrafts((prev) =>
          prev.map((dd, i) =>
            i === index
              ? {
                  ...dd,
                  rate:
                    !dd.rateManual && res.rate != null
                      ? Number(res.rate).toFixed(6).replace(/0+$/, "").replace(/\.$/, "")
                      : dd.rate,
                  rateDate: dd.rateManual ? dd.rateDate : res.rateDate,
                  rateWarning: res.warning,
                }
              : dd
          )
        );
      })
      .catch(() => {
        setDrafts((prev) =>
          prev.map((dd, i) => (i === index ? { ...dd, rateWarning: "UNAVAILABLE" } : dd))
        );
      });
  }

  // Prefill once per draft when the review loads.
  useEffect(() => {
    drafts.forEach((d, i) => prefillRate(i, d));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts.length]);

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

  function onLineItemPick(draftIndex: number, line: DraftLine, picked: { id: number }) {
    // suggestion candidates carry a reduced shape — hydrate from state
    const item = items.find((i) => i.id === picked.id);
    if (!item) return;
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

  // per-line previews + statuses (same pure math as manual entry).
  // Unmatched lines with a valid new-item draft preview against a PSEUDO
  // item (guessed base unit) — they become real items on confirm.
  const previews = useMemo(() => {
    if (!draft) return [];
    return draft.lines.map((l) => {
      const item = items.find((i) => i.id === l.itemId) ?? null;
      const lowConfidence = (l.confidence ?? 1) < 0.7;
      if (!item) {
        const hasDraft =
          l.itemId == null && l.newBaseUnit !== "" && (l.newNameZh !== "" || l.newNameEn !== "");
        if (!hasDraft)
          return { ok: false as const, status: "unmatchedItem" as LineStatus, lowConfidence };
        const r = computeLine(
          {
            quantity: l.quantity,
            purchaseUnit: l.unit as Unit,
            conversionFactor: l.factor || null,
            unitPrice: l.unitPrice || null,
            lineTotal: l.lineTotal || null,
          },
          { baseUnit: l.newBaseUnit as Unit, exchangeRateToBase: draft.rate }
        );
        if (!r.ok)
          return {
            ok: false as const,
            status: (r.code === "MISSING_FACTOR" ? "missingFactor" : "invalidNumber") as LineStatus,
            lowConfidence,
          };
        return { ok: true as const, status: "newItem" as LineStatus, lowConfidence, line: r.line, item: null };
      }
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

  // ALL-lines summary (net + list prices, order currency): every line
  // counts — including rows still flagged — so the computed number can be
  // compared against the printed receipt total.
  const check = useMemo(() => (draft ? draftCheckSummary(draft) : null), [draft]);

  const totalBase = useMemo(() => {
    if (!draft || !check) return null;
    const rateD = toDecimal(draft.rate);
    if (!rateD || rateD.lte(0)) return null;
    return check.grandNet.times(rateD);
  }, [draft, check]);

  const duplicate = useMemo(() => {
    if (!draft || !totalBase) return null;
    return findPossibleDuplicate(recentOrders, {
      supplierId: draft.supplierId,
      orderDate: draft.orderDate,
      totalBase: Number(totalBase),
      invoiceNumber: draft.invoiceNumber || null,
    });
  }, [draft, totalBase, recentOrders]);

  const allValid = !!draft && draft.lines.length > 0 && previews.every((p) => p.ok);
  const hasIncomplete = !!draft && previews.some((p) => !p.ok);
  const totalMismatch = check?.mismatch ?? null;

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
            newSupplier:
              draft.supplierId == null && draft.newSupplier
                ? {
                    name: draft.newSupplier.name.trim() || null,
                    nameEn: draft.newSupplier.nameEn.trim() || null,
                    type: draft.newSupplier.type,
                    platform: draft.newSupplier.platform.trim() || null,
                  }
                : undefined,
            orderDate: draft.orderDate,
            currency: draft.currency,
            exchangeRateToBase: draft.currency === baseCurrency ? 1 : draft.rate,
            rateSource:
              draft.currency === baseCurrency
                ? null
                : draft.rateManual
                  ? "manual"
                  : draft.rateDate
                    ? "auto"
                    : "manual",
            rateDate: draft.currency === baseCurrency || draft.rateManual ? null : draft.rateDate,
            invoiceNumber: draft.invoiceNumber.trim() || null,
            deliveryFee: draft.deliveryFee || 0,
            otherFee: draft.otherFee || 0,
            feesNote: draft.feesNote,
            note: draft.note,
            lines: draft.lines.map((l) => ({
              itemId: l.itemId,
              newItem:
                l.itemId == null
                  ? {
                      nameZh: l.newNameZh.trim() || null,
                      nameEn: l.newNameEn.trim() || null,
                      category: l.newCategory,
                      baseUnit: l.newBaseUnit,
                      alias: l.rememberAlias && l.rawItemName ? l.rawItemName : null,
                    }
                  : undefined,
              rawItemName: l.rawItemName || null,
              rawUnit: l.rawUnit,
              attribute: l.attribute || null,
              quantity: l.quantity,
              purchaseUnit: l.unit,
              conversionFactor: l.factor || null,
              unitPrice: l.unitPrice || null,
              listPrice: l.listPrice || null,
              lineTotal: l.lineTotal || null,
            })),
          },
          receiptFileIds: draft.fileIds,
        }),
      });
      router.push(`/purchases/${res.order.id}?saved=created`);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code, (err as ApiClientError).params));
      setSaving(false);
    }
  }

  // Confirm gate: a missing factor is highlighted + scrolled to, not just a
  // disabled button — the owner should SEE what still needs a number.
  function onConfirmClick() {
    if (!draft) return;
    if (!allValid) {
      const bad = draft.lines.find((_, i) => !previews[i]?.ok);
      const el = bad ? document.getElementById(`scan-line-${bad.key}`) : null;
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      setMissingFactorNote(true);
      return;
    }
    setMissingFactorNote(false);
    confirm();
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
                  onChange={(e) => {
                    const id = Number(e.target.value) || null;
                    patchDraft(tab, {
                      supplierId: id,
                      // picking an existing supplier clears the new draft
                      newSupplier: id ? null : draft.newSupplier,
                    });
                  }}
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
                {draft.supplierId == null && draft.newSupplier && (
                  <div className="mt-2 rounded-lg border border-sky-300 bg-sky-50 p-3 dark:border-sky-800 dark:bg-sky-950">
                    <div className="flex items-center gap-2">
                      <StatusBadge status="newItem" />
                      <p className="text-xs font-medium text-sky-700 dark:text-sky-300">
                        {t("newSupplierHint")}
                      </p>
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <input
                        className={input}
                        placeholder={t("newSupplierName")}
                        value={draft.newSupplier.name}
                        onChange={(e) =>
                          patchDraft(tab, {
                            newSupplier: { ...draft.newSupplier!, name: e.target.value },
                          })
                        }
                      />
                      <input
                        className={input}
                        placeholder={t("newSupplierNameEn")}
                        value={draft.newSupplier.nameEn}
                        onChange={(e) =>
                          patchDraft(tab, {
                            newSupplier: { ...draft.newSupplier!, nameEn: e.target.value },
                          })
                        }
                      />
                      <select
                        className={input}
                        value={draft.newSupplier.type}
                        onChange={(e) =>
                          patchDraft(tab, {
                            newSupplier: {
                              ...draft.newSupplier!,
                              type: e.target.value as DraftNewSupplier["type"],
                            },
                          })
                        }
                      >
                        <option value="FLOWER_MARKET">{t("supplierType_FLOWER_MARKET")}</option>
                        <option value="ONLINE_STORE">{t("supplierType_ONLINE_STORE")}</option>
                      </select>
                      <input
                        className={input}
                        placeholder={t("newSupplierPlatform")}
                        value={draft.newSupplier.platform}
                        onChange={(e) =>
                          patchDraft(tab, {
                            newSupplier: { ...draft.newSupplier!, platform: e.target.value },
                          })
                        }
                      />
                    </div>
                  </div>
                )}
              </div>
              <div>
                <label className={label}>{tp("orderDate")} *</label>
                <input
                  type="date"
                  className={input}
                  value={draft.orderDate}
                  onChange={(e) => {
                    const prevMonth = draft.orderDate.slice(0, 7);
                    const nextMonth = e.target.value.slice(0, 7);
                    patchDraft(tab, { orderDate: e.target.value });
                    // a new purchase month may need a different month-start rate
                    if (e.target.value && nextMonth !== prevMonth) prefillRate(tab, { ...draft, orderDate: e.target.value });
                  }}
                />
              </div>
              <div>
                <label className={label}>{tp("currency")}</label>
                <select
                  className={input}
                  value={draft.currency}
                  onChange={(e) => {
                    const next = e.target.value;
                    patchDraft(tab, {
                      currency: next,
                      rate: next === baseCurrency ? "1" : draft.rate,
                      rateManual: false,
                      rateDate: null,
                      rateWarning: null,
                    });
                    if (next !== baseCurrency) prefillRate(tab, { ...draft, currency: next });
                  }}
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
                    onChange={(e) => patchDraft(tab, { rate: e.target.value, rateManual: true, rateDate: null })}
                  />
                  {draft.rateManual ? (
                    <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                      {tp("rateManual")}
                    </p>
                  ) : draft.rateDate ? (
                    <p className="mt-1 text-xs text-zinc-500">{tp("rateAutoInfo", { date: draft.rateDate })}</p>
                  ) : null}
                  {draft.rateWarning === "OFFLINE_FALLBACK" && (
                    <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{tp("rateOffline")}</p>
                  )}
                  {draft.rateWarning === "UNAVAILABLE" && (
                    <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{tp("rateUnavailable")}</p>
                  )}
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
              <div>
                <label className={label}>{tp("invoiceNumber")}</label>
                <input
                  className={input}
                  value={draft.invoiceNumber}
                  onChange={(e) => patchDraft(tab, { invoiceNumber: e.target.value })}
                />
              </div>
              <div>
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
            // existing item's base unit, or the new-item draft's guessed one
            const baseUnit = item?.baseUnit ?? (l.itemId == null ? l.newBaseUnit : "");
            return (
              <div
                key={l.key}
                id={`scan-line-${l.key}`}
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
                  {l.attribute && (
                    <span className="ml-1 rounded border border-zinc-300 px-1 font-medium dark:border-zinc-600">
                      {l.attribute}
                    </span>
                  )}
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
                        const matches = suggestItems(l.rawItemName, items, 5);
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
                            {/* new-item draft: created on confirm, in the same
                                transaction as the order */}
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
                                    unit: "",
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
                            </div>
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
                      disabled={!item && !l.newBaseUnit}
                      onChange={(e) => {
                        patchLine(tab, l.key, { unit: e.target.value, factor: "" });
                        if (l.itemId)
                          prefillFactor(tab, l.key, l.itemId, e.target.value);
                      }}
                    >
                      {!item && !l.newBaseUnit && <option value="">—</option>}
                      {item
                        ? unitsFor(item).map((u) => (
                            <option key={u} value={u}>
                              {tu(u)}
                            </option>
                          ))
                        : l.newBaseUnit &&
                          (l.newCategory === "FLOWER"
                            ? [...FLOWER_PURCHASE_UNITS]
                            : [...SUPPLY_PURCHASE_UNITS]
                          ).map((u) => (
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
                    {baseUnit && l.unit && l.unit !== baseUnit ? (
                      <>
                        <input
                          className={`${input} ${p && !p.ok && p.status === "missingFactor" ? "border-red-500 ring-2 ring-red-200 dark:ring-red-900" : ""}`}
                          id={`factor-${l.key}`}
                          type="number"
                          step={factorMustBeInteger(baseUnit as Unit) ? "1" : "0.0001"}
                          min={factorMustBeInteger(baseUnit as Unit) ? "1" : "0"}
                          inputMode={factorMustBeInteger(baseUnit as Unit) ? "numeric" : "decimal"}
                          value={l.factor}
                          onChange={(e) => patchLine(tab, l.key, { factor: e.target.value })}
                        />
                        {l.factor ? (
                          <p className="mt-1 text-xs text-zinc-500">
                            {tp("factorHint", {
                              unit: tu(l.unit),
                              factor: l.factor,
                              baseUnit: tu(baseUnit),
                            })}
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                            {tp("factorMissing")}
                          </p>
                        )}
                        {factorMustBeInteger(baseUnit as Unit) && (
                          <p className="mt-1 text-xs text-zinc-400">{tp("factorWhole")}</p>
                        )}
                      </>
                    ) : (
                      <p className="py-2 text-xs text-zinc-400">—</p>
                    )}
                  </div>
                  <div>
                    <label className={label}>{tp("listPrice")}</label>
                    <input
                      className={`${input} line-through decoration-zinc-400`}
                      type="number"
                      step="0.0001"
                      min="0"
                      placeholder="—"
                      value={l.listPrice}
                      onChange={(e) => patchLine(tab, l.key, { listPrice: e.target.value })}
                    />
                    <p className="mt-1 text-center text-xs text-zinc-400">{tp("net")}</p>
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
                    {Number(p.line.baseQuantity)} {tu(baseUnit)} ·{" "}
                    {tp("lineCostPerStem", { unit: tu(baseUnit) })}{" "}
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

          {/* summary + confirm — totals include ALL lines (even flagged
              ones) so they can be compared against the printed receipt */}
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
            {check && (
              <div className="text-sm">
                <div className="flex justify-between">
                  <span>{tp("subtotal")}</span>
                  <span>
                    {formatMoney(Number(check.netSubtotal), currency, locale)}
                    {draft.currency !== baseCurrency && totalBase != null && (
                      <span className="ml-2 text-zinc-500">
                        ({formatMoney(Number(check.netSubtotal.times(toDecimal(draft.rate) ?? 0)), baseCurrency as Currency, locale)})
                      </span>
                    )}
                  </span>
                </div>
                {check.listSubtotal && check.listSubtotal.gt(check.netSubtotal) && (
                  <div className="mt-1 flex justify-between text-zinc-500">
                    <span>{t("youSaved")}</span>
                    <span>
                      <span className="line-through">
                        {formatMoney(Number(check.listSubtotal), currency, locale)}
                      </span>{" "}
                      <span className="font-medium text-emerald-600 dark:text-emerald-400">
                        −{formatMoney(Number(check.listSubtotal.minus(check.netSubtotal)), currency, locale)}
                      </span>
                      {draft.totalSaved != null &&
                        Math.abs(Number(check.listSubtotal.minus(check.netSubtotal)) - Number(draft.totalSaved)) > 0.01 && (
                          <span className="ml-1 text-amber-600 dark:text-amber-400">
                            ({t("receiptSaysSaved", { amount: formatMoney(Number(draft.totalSaved), currency, locale) })})
                          </span>
                        )}
                    </span>
                  </div>
                )}
                <div className="mt-1 flex justify-between font-semibold">
                  <span>{tp("total")}</span>
                  <span>
                    {formatMoney(Number(check.grandNet), currency, locale)}
                    {draft.currency !== baseCurrency && (
                      <span className="ml-2 text-zinc-500">
                        ({formatMoney(Number(totalBase ?? 0), baseCurrency as Currency, locale)})
                      </span>
                    )}
                  </span>
                </div>
              </div>
            )}
            {hasIncomplete && (
              <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
                {t("incompleteNote")}
              </p>
            )}
            {totalMismatch === true && check && (
              <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
                {t("totalMismatch", {
                  receipt: formatMoney(
                    Number(draft.receiptTotal ?? 0),
                    currency,
                    locale
                  ),
                  computed: formatMoney(Number(check.grandNet), currency, locale),
                })}
              </p>
            )}
            {duplicate && (
              <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
                {t("duplicateWarning")}{" "}
                <Link href={`/purchases/${duplicate.id}`} className="underline">
                  #{duplicate.id} · {formatDate(duplicate.orderDate, locale)}
                  {duplicate.invoiceNumber ? ` · ${duplicate.invoiceNumber}` : ""}
                </Link>
              </p>
            )}
            {error && (
              <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>
            )}
            {missingFactorNote && !allValid && (
              <p className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
                {t("fixLinesFirst")}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={saving}
                onClick={onConfirmClick}
                className="rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
              >
                {saving ? tc("loading") : t("confirm")}
              </button>
              <p className="text-xs text-zinc-500">{t("confirmHint")}</p>
            </div>
            {/* debug: the model's verbatim JSON */}
            {draft.raw != null && (
              <details className="mt-4">
                <summary className="cursor-pointer text-xs text-zinc-500 hover:underline">
                  {t("rawResult")}
                </summary>
                <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-zinc-100 p-3 text-xs text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                  {JSON.stringify(draft.raw, null, 2)}
                </pre>
              </details>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
