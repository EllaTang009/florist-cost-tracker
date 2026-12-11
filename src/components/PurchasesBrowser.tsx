"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { errorMessage, displayName, formatDate, formatDateTime } from "@/lib/format";
import { formatMoney } from "@/lib/currency";
import type { Currency } from "@/lib/currency";
import type { PurchaseOrderListDTO, SupplierDTO } from "@/lib/types";

type SortKey = "orderDate" | "createdAt";

export default function PurchasesBrowser({ baseCurrency }: { baseCurrency: string }) {
  const t = useTranslations("purchases");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();

  const [orders, setOrders] = useState<PurchaseOrderListDTO[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [sort, setSort] = useState<SortKey>("orderDate");
  const [error, setError] = useState<string | null>(null);
  // success message handed over from the detail page (?deleted=1), read once
  // at mount and stripped from the URL so a refresh won't repeat it
  const [deleted] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("deleted") === "1";
  });

  useEffect(() => {
    const params = new URLSearchParams();
    if (month) params.set("month", month);
    if (supplierId) params.set("supplierId", supplierId);
    apiFetch<{ orders: PurchaseOrderListDTO[] }>(`/api/purchase-orders?${params}`)
      .then((data) => {
        setOrders(data.orders);
        setError(null);
      })
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => setLoading(false));
  }, [month, supplierId, te]);

  useEffect(() => {
    if (!deleted) return;
    const params = new URLSearchParams(window.location.search);
    params.delete("deleted");
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  useEffect(() => {
    apiFetch<{ suppliers: SupplierDTO[] }>("/api/suppliers")
      .then((data) => setSuppliers(data.suppliers))
      .catch(() => undefined);
  }, []);

  // Sorted newest-first by the chosen date (server default: purchase date).
  const sorted = useMemo(() => {
    const key = sort === "createdAt" ? (o: PurchaseOrderListDTO) => o.createdAt : (o: PurchaseOrderListDTO) => o.orderDate;
    return [...orders].sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : b.id - a.id));
  }, [orders, sort]);

  function sortButton(key: SortKey, text: string) {
    return (
      <button
        type="button"
        onClick={() => setSort(key)}
        className={`inline-flex items-center gap-1 uppercase tracking-wide ${
          sort === key ? "font-semibold text-zinc-900 dark:text-zinc-100" : "hover:text-zinc-900 dark:hover:text-zinc-100"
        }`}
      >
        {text}
        {sort === key && <span aria-hidden>↓</span>}
      </button>
    );
  }

  return (
    <div className="mt-6">
      <div className="z-20 bg-zinc-50 py-2 dark:bg-black md:sticky md:top-[8rem]">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            aria-label={t("allMonths")}
          />
          <select
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          >
            <option value="">{t("allSuppliers")}</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {displayName(locale, s)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <Link
            href="/purchases/scan"
            className="rounded-full border border-zinc-900 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            {t("scan")}
          </Link>
          <Link
            href="/purchases/new"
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
      {!error && deleted && (
        <p className="mt-4 rounded-lg border border-green-300 bg-green-50 px-4 py-2 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300">
          {t("deleted")}
        </p>
      )}

      <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-200 bg-white lg:overflow-visible dark:border-zinc-800 dark:bg-zinc-950">
        <table className="w-full text-left text-sm lg:rounded-lg">
          <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            <tr>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{sortButton("orderDate", t("orderDate"))}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{sortButton("createdAt", t("enteredAt"))}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("supplier")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("source")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("invoiceNumber")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("lines")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("currency")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("total")}</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                  {tc("loading")}
                </td>
              </tr>
            )}
            {!loading && sorted.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                  {month || supplierId ? t("noResults") : t("empty")}
                </td>
              </tr>
            )}
            {sorted.map((o) => (
              <tr
                key={o.id}
                className="border-b border-zinc-100 last:border-0 hover:bg-zinc-50 dark:border-zinc-900 dark:hover:bg-zinc-900/50"
              >
                <td className="px-4 py-3">
                  <Link href={`/purchases/${o.id}`} className="font-medium text-zinc-900 hover:underline dark:text-zinc-100">
                    {formatDate(o.orderDate, locale)}
                  </Link>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-zinc-500">
                  {formatDateTime(o.createdAt, locale)}
                </td>
                <td className="px-4 py-3">
                  <Link href={`/purchases/${o.id}`} className="hover:underline">
                    {displayName(locale, o.supplier)}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${
                      o.source === "AI"
                        ? "border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300"
                        : "border-zinc-300 bg-zinc-50 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                    }`}
                  >
                    {o.source === "AI" ? t("source_AI") : t("source_MANUAL")}
                  </span>
                </td>
                <td className="px-4 py-3 text-zinc-500">{o.invoiceNumber ?? "—"}</td>
                <td className="px-4 py-3">{t("linesCount", { count: o._count.lines })}</td>
                <td className="px-4 py-3">
                  {o.currency}
                  {o.currency !== baseCurrency && (
                    <span
                      className="ml-1 text-xs text-zinc-500"
                      title={o.rateSource === "manual" ? t("rateManual") : o.rateDate ?? undefined}
                    >
                      @ {Number(o.exchangeRateToBase).toFixed(4)}
                      {o.rateSource === "manual" ? " *" : ""}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 font-medium">
                  {formatMoney(Number(o.totalBase), baseCurrency as Currency, locale)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
