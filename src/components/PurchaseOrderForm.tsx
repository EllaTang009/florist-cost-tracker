"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { errorMessage, displayName } from "@/lib/format";
import { formatMoney, isCurrency, type Currency } from "@/lib/currency";
import { FLOWER_PURCHASE_UNITS, SUPPLY_PURCHASE_UNITS, factorMustBeInteger } from "@/lib/units";
import { computeLine, computeOrderTotals, needsConversion, toDecimal } from "@/lib/purchase-math";
import type { Unit } from "@prisma/client";
import type { ItemDTO, PurchaseOrderDTO, SupplierDTO } from "@/lib/types";

const input =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const label = "block text-xs font-medium text-zinc-600 dark:text-zinc-400";

type LineState = {
  key: number;
  itemId: number | null;
  query: string;
  qty: string;
  unit: string;
  factor: string;
  price: string;
  total: string;
};

function blankLine(key: number): LineState {
  return { key, itemId: null, query: "", qty: "", unit: "", factor: "", price: "", total: "" };
}

function localToday(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function unitsForItem(item: ItemDTO | null): string[] {
  if (!item) return [];
  return item.category === "FLOWER" ? [...FLOWER_PURCHASE_UNITS] : [...SUPPLY_PURCHASE_UNITS];
}

export default function PurchaseOrderForm({
  baseCurrency,
  orderId,
}: {
  baseCurrency: string;
  orderId?: number;
}) {
  const t = useTranslations("purchases");
  const ts = useTranslations("suppliers");
  const tu = useTranslations("units");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();
  const router = useRouter();

  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);
  const [items, setItems] = useState<ItemDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const [supplierId, setSupplierId] = useState("");
  const [orderDate, setOrderDate] = useState(localToday());
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [currency, setCurrency] = useState<string>(baseCurrency);
  const [rate, setRate] = useState("1");
  // rate provenance: auto = official month-start rate (prefilled), manual =
  // the owner typed their own (e.g. to match the card charge). rateMeta
  // carries the publication date + source behind the current auto prefill.
  const [rateManual, setRateManual] = useState(false);
  const [rateMeta, setRateMeta] = useState<{ rateDate: string | null; source: string } | null>(null);
  const [rateWarning, setRateWarning] = useState<string | null>(null);
  // mirror for the prefill effect (avoids refetching on every keystroke)
  const rateManualRef = useRef(false);
  const [deliveryFee, setDeliveryFee] = useState("");
  const [otherFee, setOtherFee] = useState("");
  const [feesNote, setFeesNote] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<LineState[]>([blankLine(1)]);
  const [nextKey, setNextKey] = useState(2);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load suppliers + items once; in edit mode also load the order.
  useEffect(() => {
    Promise.all([
      apiFetch<{ suppliers: SupplierDTO[] }>("/api/suppliers"),
      apiFetch<{ items: ItemDTO[] }>("/api/items?includeInactive=1"),
      orderId
        ? apiFetch<{ order: PurchaseOrderDTO }>(`/api/purchase-orders/${orderId}`)
        : Promise.resolve(null),
    ])
      .then(([s, i, o]) => {
        setSuppliers(s.suppliers);
        setItems(i.items);
        if (o) {
          const order = o.order;
          setSupplierId(String(order.supplierId));
          setOrderDate(order.orderDate);
          setInvoiceNumber(order.invoiceNumber ?? "");
          setCurrency(order.currency);
          setRate(Number(order.exchangeRateToBase).toFixed(6).replace(/0+$/, "").replace(/\.$/, ""));
          setRateManual(order.rateSource === "manual");
          rateManualRef.current = order.rateSource === "manual";
          setRateMeta(
            order.rateSource && order.rateSource !== "manual"
              ? { rateDate: order.rateDate ? order.rateDate.slice(0, 10) : null, source: order.rateSource }
              : null
          );
          setDeliveryFee(Number(order.deliveryFee) === 0 ? "" : String(Number(order.deliveryFee)));
          setOtherFee(Number(order.otherFee) === 0 ? "" : String(Number(order.otherFee)));
          setFeesNote(order.feesNote ?? "");
          setNote(order.note ?? "");
          setLines(
            order.lines.map((l, idx) => ({
              key: idx + 1,
              itemId: l.itemId,
              query: displayName(locale, l.item),
              qty: String(Number(l.quantity)),
              unit: l.purchaseUnit,
              factor: String(Number(l.conversionFactor)),
              price: String(Number(l.unitPrice)),
              total: "",
            }))
          );
          setNextKey(order.lines.length + 1);
        }
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => {
        setLoaded(true);
        setHydrated(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  const isBase = currency === baseCurrency;

  // Prefill the official month-start rate for a NEW order whenever the
  // currency or the purchase month changes (never in edit mode — an existing
  // order keeps the rate it was saved with). Manual edits by the owner are
  // kept: prefill only fills an untouched field.
  useEffect(() => {
    if (orderId || !loaded || !hydrated) return;
    // USD (base) orders are not converted; the currency select and supplier
    // handlers reset the rate when switching back to the base currency
    if (currency === baseCurrency) return;
    const month = orderDate.slice(0, 7);
    let live = true;
    apiFetch<{ rate: number | null; rateDate: string | null; source: string; warning: string | null }>(
      `/api/fx?currency=${encodeURIComponent(currency)}&month=${encodeURIComponent(month)}`
    )
      .then((d) => {
        if (!live) return;
        setRateMeta({ rateDate: d.rateDate, source: d.source });
        setRateWarning(d.warning);
        if (d.rate != null && !rateManualRef.current) {
          // prefill only fills a field the owner has not typed into
          setRate(Number(d.rate).toFixed(6).replace(/0+$/, "").replace(/\.$/, ""));
        }
      })
      .catch(() => {
        if (live) setRateWarning("UNAVAILABLE");
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currency, orderDate.slice(0, 7), loaded, hydrated, orderId]);

  function onSupplierChange(value: string) {
    setSupplierId(value);
    const s = suppliers.find((x) => x.id === Number(value));
    if (s && s.defaultCurrency && isCurrency(s.defaultCurrency)) {
      setCurrency(s.defaultCurrency);
      if (s.defaultCurrency === baseCurrency) resetRateToBase();
    }
  }

  // switching to the base currency: rate fixed at 1, no provenance, no warning
  function resetRateToBase() {
    setRate("1");
    setRateManual(false);
    rateManualRef.current = false;
    setRateMeta(null);
    setRateWarning(null);
  }

  function unitsFor(item: ItemDTO | null): string[] {
    if (!item) return [];
    return item.category === "FLOWER" ? [...FLOWER_PURCHASE_UNITS] : [...SUPPLY_PURCHASE_UNITS];
  }

  // Remembered factor for a (supplier, item, unit) — prefills the factor field.
  function prefillFactor(lineKey: number, item: ItemDTO, unit: string) {
    if (!supplierId || !unit) return;
    apiFetch<{ factor: string | null }>(
      `/api/conversion-factors?itemId=${item.id}&supplierId=${supplierId}&unit=${encodeURIComponent(unit)}`
    )
      .then((d) => {
        setLines((prev) =>
          prev.map((l) =>
            l.key === lineKey
              ? { ...l, factor: d.factor ? String(Number(d.factor)) : item.defaultConversionFactor ? String(Number(item.defaultConversionFactor)) : "" }
              : l
          )
        );
      })
      .catch(() => {
        setLines((prev) =>
          prev.map((l) =>
            l.key === lineKey && !l.factor && item.defaultConversionFactor
              ? { ...l, factor: String(Number(item.defaultConversionFactor)) }
              : l
          )
        );
      });
  }

  function updateLine(key: number, patch: Partial<LineState>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function onItemPick(key: number, item: ItemDTO) {
    const unit = item.defaultPurchaseUnit ?? unitsFor(item)[0] ?? "";
    updateLine(key, { itemId: item.id, query: displayName(locale, item), unit });
    prefillFactor(key, item, unit);
  }

  function onUnitChange(key: number, unit: string) {
    const line = lines.find((l) => l.key === key);
    const item = items.find((i) => i.id === line?.itemId) ?? null;
    updateLine(key, { unit, factor: "" });
    if (item) prefillFactor(key, item, unit);
  }

  // Live preview per line (same pure math the server uses).
  const previews = useMemo(() => {
    return lines.map((l) => {
      const item = items.find((i) => i.id === l.itemId) ?? null;
      if (!item) return { ok: false as const, missing: false };
      const r = computeLine(
        {
          quantity: l.qty,
          purchaseUnit: l.unit as Unit,
          conversionFactor: l.factor || null,
          unitPrice: l.price || null,
          lineTotal: l.total || null,
        },
        { baseUnit: item.baseUnit as Unit, exchangeRateToBase: rate }
      );
      if (r.ok) return { ok: true as const, line: r.line, missing: false, item };
      return { ok: false as const, missing: r.code === "MISSING_FACTOR", item };
    });
  }, [lines, items, rate]);

  const totals = useMemo(() => {
    const ok = previews.filter((p) => p.ok);
    if (ok.length === 0) return null;
    const rateD = toDecimal(rate);
    if (!rateD || rateD.lte(0)) return null;
    return computeOrderTotals({
      lines: ok.flatMap((p) => (p.ok ? [{ lineTotal: p.line.lineTotal }] : [])),
      deliveryFee: deliveryFee || 0,
      otherFee: otherFee || 0,
      exchangeRateToBase: rateD,
    });
  }, [previews, rate, deliveryFee, otherFee]);

  const missingFactorOnSomeLine = previews.some((p) => !p.ok && p.missing);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload = {
        supplierId: Number(supplierId),
        orderDate,
        invoiceNumber: invoiceNumber.trim() || null,
        currency,
        exchangeRateToBase: isBase ? 1 : rate,
        rateSource: isBase ? null : rateManual ? "manual" : (rateMeta?.source ?? "manual"),
        rateDate: isBase || rateManual ? null : (rateMeta?.rateDate ?? null),
        deliveryFee: deliveryFee || 0,
        otherFee: otherFee || 0,
        feesNote: feesNote || null,
        note: note || null,
        lines: lines.map((l) => ({
          itemId: l.itemId,
          quantity: l.qty,
          purchaseUnit: l.unit,
          conversionFactor: l.factor || null,
          unitPrice: l.price || null,
          lineTotal: l.total || null,
        })),
      };
      const res = orderId
        ? await apiFetch<{ order: PurchaseOrderDTO }>(`/api/purchase-orders/${orderId}`, {
            method: "PUT",
            body: JSON.stringify(payload),
          })
        : await apiFetch<{ order: PurchaseOrderDTO }>("/api/purchase-orders", {
            method: "POST",
            body: JSON.stringify(payload),
          });
      router.push(orderId ? `/purchases/${res.order.id}?saved=1` : `/purchases/${res.order.id}?saved=created`);
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code, (err as ApiClientError).params));
      setSaving(false);
    }
  }

  if (!loaded) {
    return <p className="mt-6 text-sm text-zinc-500">{tc("loading")}</p>;
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-6">
      {/* order header */}
      <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className={label}>{ts("title")} *</label>
            <select className={input} value={supplierId} required onChange={(e) => onSupplierChange(e.target.value)}>
              <option value="">—</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {displayName(locale, s)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label}>{t("orderDate")} *</label>
            <input type="date" className={input} value={orderDate} required onChange={(e) => setOrderDate(e.target.value)} />
          </div>
          <div>
            <label className={label}>{t("invoiceNumber")}</label>
            <input
              className={input}
              value={invoiceNumber}
              placeholder="—"
              onChange={(e) => setInvoiceNumber(e.target.value)}
            />
          </div>
          <div>
            <label className={label}>{t("currency")}</label>
            <select
              className={input}
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value);
                if (e.target.value === baseCurrency) resetRateToBase();
              }}
            >
              {isCurrency(currency) ? null : <option value={currency}>{currency}</option>}
              <option value="USD">USD ($)</option>
              <option value="CNY">CNY (¥)</option>
            </select>
            <p className="mt-1 text-xs text-zinc-500">{t("currencyHint")}</p>
          </div>
        </div>
        {!isBase && (
          <div className="mt-4">
            <label className={label}>{t("exchangeRate", { currency, base: baseCurrency })} *</label>
            <input
              className={input}
              type="number"
              step="0.000001"
              min="0"
              value={rate}
              required
              onChange={(e) => {
                setRate(e.target.value);
                setRateManual(true);
                rateManualRef.current = true;
              }}
            />
            {rateManual ? (
              <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">{t("rateManual")}</p>
            ) : rateMeta ? (
              <p className="mt-1 text-xs text-zinc-500">
                {t("rateAutoInfo", {
                  date: rateMeta.rateDate ?? "",
                  source: rateMeta.source === "seed" ? t("rateSeed") : "",
                })}
              </p>
            ) : null}
            {rateWarning === "OFFLINE_FALLBACK" && (
              <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t("rateOffline")}</p>
            )}
            {rateWarning === "UNAVAILABLE" && (
              <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t("rateUnavailable")}</p>
            )}
          </div>
        )}
      </div>

      {/* lines */}
      <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="space-y-4">
          {lines.map((l, idx) => {
            const item = items.find((i) => i.id === l.itemId) ?? null;
            const p = previews[idx];
            const matches =
              l.query.trim() === "" || item
                ? []
                : items
                    .filter((i) => {
                      const q = l.query.trim().toLowerCase();
                      return (
                        (i.nameZh ?? "").toLowerCase().includes(q) ||
                        (i.nameEn ?? "").toLowerCase().includes(q) ||
                        i.aliases.some((a) => a.aliasLower.includes(q))
                      );
                    })
                    .slice(0, 6);
            return (
              <div key={l.key} className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
                <div className="grid gap-3 md:grid-cols-12">
                  {/* item search */}
                  <div className="relative md:col-span-4">
                    <label className={label}>{t("lineItem")} *</label>
                    <input
                      className={input}
                      value={l.query}
                      placeholder={t("lineItemPlaceholder")}
                      autoComplete="off"
                      onChange={(e) => updateLine(l.key, { query: e.target.value, itemId: null })}
                    />
                    {matches.length > 0 && (
                      <ul className="absolute z-10 mt-1 w-full rounded-lg border border-zinc-200 bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                        {matches.map((m) => (
                          <li key={m.id}>
                            <button
                              type="button"
                              className="w-full px-3 py-2 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              onClick={() => onItemPick(l.key, m)}
                            >
                              {displayName(locale, m)}
                              <span className="ml-2 text-xs text-zinc-500">
                                {m.aliases.length > 0 ? m.aliases[0].alias : ""}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {/* qty */}
                  <div className="md:col-span-2">
                    <label className={label}>{t("lineQuantity")} *</label>
                    <input
                      className={input}
                      type="number"
                      step="0.001"
                      min="0"
                      value={l.qty}
                      onChange={(e) => updateLine(l.key, { qty: e.target.value })}
                    />
                  </div>
                  {/* unit + factor */}
                  <div className="md:col-span-3">
                    <label className={label}>{t("lineUnit")}</label>
                    <select
                      className={input}
                      value={l.unit}
                      disabled={!item}
                      onChange={(e) => onUnitChange(l.key, e.target.value)}
                    >
                      {!item && <option value="">—</option>}
                      {item &&
                        unitsForItem(item).map((u) => (
                          <option key={u} value={u}>
                            {tu(u)}
                          </option>
                        ))}
                    </select>
                    {item && needsConversion(l.unit as Unit, item.baseUnit as Unit) && (
                      <div className="mt-1">
                        <input
                          className={input}
                          type="number"
                          step={factorMustBeInteger(item.baseUnit as Unit) ? "1" : "0.0001"}
                          min={factorMustBeInteger(item.baseUnit as Unit) ? "1" : "0"}
                          inputMode={factorMustBeInteger(item.baseUnit as Unit) ? "numeric" : "decimal"}
                          placeholder={t("factor")}
                          value={l.factor}
                          onChange={(e) => updateLine(l.key, { factor: e.target.value })}
                        />
                        {l.factor ? (
                          <p className="mt-1 text-xs text-zinc-500">
                            {t("factorHint", { unit: tu(l.unit), factor: l.factor, baseUnit: tu(item.baseUnit) })}
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t("factorMissing")}</p>
                        )}
                        {factorMustBeInteger(item.baseUnit as Unit) && (
                          <p className="mt-1 text-xs text-zinc-400">{t("factorWhole")}</p>
                        )}
                      </div>
                    )}
                  </div>
                  {/* price or total */}
                  <div className="md:col-span-2">
                    <label className={label}>{t("linePrice")}</label>
                    <input
                      className={input}
                      type="number"
                      step="0.0001"
                      min="0"
                      value={l.price}
                      onChange={(e) => updateLine(l.key, { price: e.target.value, total: "" })}
                    />
                    <p className="mt-1 text-center text-xs text-zinc-400">{t("or")}</p>
                    <input
                      className={input}
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder={t("lineTotal")}
                      value={l.total}
                      onChange={(e) => updateLine(l.key, { total: e.target.value, price: "" })}
                    />
                  </div>
                  {/* preview + remove */}
                  <div className="flex items-center justify-between gap-2 md:col-span-1">
                    <div className="text-xs">
                      {p?.ok && (
                        <>
                          <p className="font-medium text-zinc-700 dark:text-zinc-300">
                            {formatMoney(Number(p.line.lineTotal), currency as Currency, locale)}
                          </p>
                          <p className="text-zinc-500">
                            {t("lineCostPerStem", { unit: tu(item?.baseUnit ?? "") })}{" "}
                            {formatMoney(Number(p.line.costPerBaseUnit), currency as Currency, locale)}
                          </p>
                        </>
                      )}
                      {p && !p.ok && p.missing && (
                        <p className="text-amber-600 dark:text-amber-400">{t("factorMissing")}</p>
                      )}
                    </div>
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                        className="rounded-lg border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                      >
                        {t("removeLine")}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => {
            setLines((prev) => [...prev, blankLine(nextKey)]);
            setNextKey((k) => k + 1);
          }}
          className="mt-4 rounded-full border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          {t("addLine")}
        </button>
        {missingFactorOnSomeLine && (
          <p className="mt-3 text-sm text-amber-600 dark:text-amber-400">{t("missingFactorHelp")}</p>
        )}
      </div>

      {/* fees + summary */}
      <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label}>{t("deliveryFee")}</label>
            <input className={input} type="number" step="0.01" min="0" value={deliveryFee} onChange={(e) => setDeliveryFee(e.target.value)} />
          </div>
          <div>
            <label className={label}>{t("otherFee")}</label>
            <input className={input} type="number" step="0.01" min="0" value={otherFee} onChange={(e) => setOtherFee(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className={label}>{t("feesNote")}</label>
            <input className={input} value={feesNote} onChange={(e) => setFeesNote(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className={label}>{t("note")}</label>
            <textarea className={input} rows={2} value={note} placeholder={t("notesPlaceholder")} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        {totals && (
          <div className="mt-4 rounded-lg bg-zinc-50 p-4 text-sm dark:bg-zinc-900">
            <div className="flex justify-between">
              <span>{t("subtotal")}</span>
              <span>{formatMoney(Number(totals.subtotal), currency as Currency, locale)}</span>
            </div>
            <div className="mt-1 flex justify-between">
              <span>{t("total")}</span>
              <span className="font-semibold">{formatMoney(Number(totals.totalBase), baseCurrency as Currency, locale)}</span>
            </div>
            <p className="mt-2 text-xs text-zinc-500">{t("previewNote")}</p>
          </div>
        )}
      </div>

      {error && (
        <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={saving || missingFactorOnSomeLine}
          className="rounded-full bg-zinc-900 px-5 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {saving ? tc("loading") : tc("save")}
        </button>
        <button
          type="button"
          onClick={() => router.push(orderId ? `/purchases/${orderId}` : "/purchases")}
          className="rounded-full border border-zinc-300 px-5 py-2 text-sm text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {tc("cancel")}
        </button>
      </div>
    </form>
  );
}
