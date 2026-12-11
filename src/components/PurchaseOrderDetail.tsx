"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { errorMessage, displayName, formatDate, formatDateTime } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/currency";
import type { PurchaseOrderDTO } from "@/lib/types";

export default function PurchaseOrderDetail({
  orderId,
  baseCurrency,
}: {
  orderId: number;
  baseCurrency: string;
}) {
  const t = useTranslations("purchases");
  const tu = useTranslations("units");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();
  const router = useRouter();

  const [order, setOrder] = useState<PurchaseOrderDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // success message handed over from the form (?saved=created|1), read once
  // at mount and stripped from the URL so a refresh won't repeat it
  const [savedKind] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("saved");
  });

  useEffect(() => {
    apiFetch<{ order: PurchaseOrderDTO }>(`/api/purchase-orders/${orderId}`)
      .then((data) => setOrder(data.order))
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => setLoading(false));
  }, [orderId, te]);

  useEffect(() => {
    if (savedKind == null) return;
    const params = new URLSearchParams(window.location.search);
    params.delete("saved");
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  async function remove() {
    if (!order) return;
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(`/api/purchase-orders/${order.id}`, { method: "DELETE" });
      router.push("/purchases?deleted=1");
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
      setDeleting(false);
      setConfirming(false);
    }
  }

  if (loading) return <p className="mt-6 text-sm text-zinc-500">{tc("loading")}</p>;
  if (error && !order)
    return (
      <div className="mt-6">
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        <Link href="/purchases" className="mt-3 inline-block text-sm hover:underline">
          ← {t("backToList")}
        </Link>
      </div>
    );
  if (!order) return null;

  const currency = order.currency as Currency;
  const base = baseCurrency as Currency;
  const isBase = order.currency === baseCurrency;

  return (
    <div className="mt-6">
      <Link href="/purchases" className="text-sm text-zinc-500 hover:underline">
        ← {t("backToList")}
      </Link>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">
        {formatDate(order.orderDate, locale)} · {displayName(locale, order.supplier)}
        {order.invoiceNumber && (
          <span className="ml-2 text-sm font-normal text-zinc-500">
            {t("invoiceNumber")}: {order.invoiceNumber}
          </span>
        )}
      </h1>
      <p className="mt-1 text-xs text-zinc-500">
        {t("orderDate")}: {formatDate(order.orderDate, locale)} · {t("enteredAt")}:{" "}
        {formatDateTime(order.createdAt, locale)}
      </p>
        <div className="flex gap-2">
          <Link
            href={`/purchases/${order.id}/edit`}
            className="rounded-full border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            {tc("edit")}
          </Link>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="rounded-full border border-red-300 px-4 py-2 text-sm text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
          >
            {t("deleteTitle")}
          </button>
        </div>
      </div>

      {error && (
        <p className="mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
      {!error && savedKind && (
        <p className="mt-4 rounded-lg border border-green-300 bg-green-50 px-4 py-2 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300">
          {savedKind === "created" ? t("created") : t("saved")}
        </p>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-xs text-zinc-500">
            {order.source === "AI" ? t("source_AI") : t("source_MANUAL")}
          </p>
          <p className="mt-1 text-lg font-semibold">
            {formatMoney(Number(order.totalBase), base, locale)}
          </p>
          <p className="text-xs text-zinc-500">{t("total", { currency: "" })}</p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-xs text-zinc-500">{t("subtotal")}</p>
          <p className="mt-1 font-medium">{formatMoney(Number(order.subtotal), currency, locale)}</p>
          {!isBase && (
            <p className="text-xs text-zinc-500">
              {t("rate")}: 1 {order.currency} = {Number(order.exchangeRateToBase).toFixed(4)} {baseCurrency}
              {order.rateSource === "manual" && (
                <span className="ml-1 font-medium text-amber-600 dark:text-amber-400">({t("rateManual")})</span>
              )}
              {order.rateSource && order.rateSource !== "manual" && order.rateDate && (
                <span className="ml-1">
                  ({t("rateAutoInfo", { date: order.rateDate.slice(0, 10) })})
                </span>
              )}
            </p>
          )}
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-xs text-zinc-500">{t("deliveryFee")}</p>
          <p className="mt-1 font-medium">{formatMoney(Number(order.deliveryFee), currency, locale)}</p>
          {order.feesNote && <p className="text-xs text-zinc-500">{order.feesNote}</p>}
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-xs text-zinc-500">{t("otherFee")}</p>
          <p className="mt-1 font-medium">{formatMoney(Number(order.otherFee), currency, locale)}</p>
        </div>
      </div>

      {order.note && (
        <p className="mt-4 rounded-lg bg-zinc-50 px-4 py-3 text-sm text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
          {order.note}
        </p>
      )}

      {order.receiptFiles.length > 0 && (
        <div className="mt-4">
          <p className="text-xs uppercase tracking-wide text-zinc-500">{t("receiptPhotos")}</p>
          <div className="mt-2 flex flex-wrap gap-3">
            {order.receiptFiles.map((f) => (
              <a
                key={f.id}
                href={`/api/uploads/${f.id}/file`}
                target="_blank"
                rel="noreferrer"
                title={f.originalName}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/uploads/${f.id}/file`}
                  alt={f.originalName}
                  className="h-24 w-24 rounded-lg border border-zinc-200 object-cover dark:border-zinc-800"
                />
              </a>
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            <tr>
              <th className="px-4 py-3">{t("lineItem")}</th>
              <th className="px-4 py-3">{t("lineQuantity")}</th>
              <th className="px-4 py-3">{t("factor")}</th>
              <th className="px-4 py-3">{t("linePrice")}</th>
              <th className="px-4 py-3">{t("lineTotal")}</th>
              <th className="px-4 py-3">{t("lineCostPerStem", { unit: "" })}</th>
            </tr>
          </thead>
          <tbody>
            {order.lines.map((l) => (
              <tr key={l.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-900">
                <td className="px-4 py-3 font-medium">
                  {displayName(locale, l.item)}
                  {l.rawItemName && (
                    <span className="block text-xs text-zinc-400">
                      {t("rawRecorded", { raw: `${l.rawItemName} ${l.rawUnit ?? ""}`.trim() })}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  {Number(l.quantity)} {tu(l.purchaseUnit)}
                  <span className="block text-xs text-zinc-500">
                    = {Number(l.baseQuantity)} {tu(l.item.baseUnit)}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {Number(l.conversionFactor) === 1 ? "—" : `${Number(l.conversionFactor)}`}
                </td>
                <td className="px-4 py-3">{formatMoney(Number(l.unitPrice), currency, locale)}</td>
                <td className="px-4 py-3">{formatMoney(Number(l.lineTotal), currency, locale)}</td>
                <td className="px-4 py-3">
                  {formatMoney(Number(l.costPerBaseUnit), currency, locale)}
                  {!isBase && (
                    <span className="block text-xs text-zinc-500">
                      {formatMoney(Number(l.costPerBaseUnitBase), base, locale)}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 dark:bg-zinc-950">
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{t("deleteTitle")}</h2>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
              {t("deleteBody", { count: order.lines.length })}
            </p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-full border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                {tc("cancel")}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={remove}
                className="rounded-full bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50"
              >
                {t("deleteConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
