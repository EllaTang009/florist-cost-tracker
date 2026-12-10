"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { errorMessage, displayName } from "@/lib/format";
import { formatMoney } from "@/lib/currency";
import type { Currency } from "@/lib/currency";
import type { PurchaseOrderListDTO, SupplierDTO } from "@/lib/types";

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
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (month) params.set("month", month);
    if (supplierId) params.set("supplierId", supplierId);
    apiFetch<{ orders: PurchaseOrderListDTO[] }>(`/api/purchase-orders?${params}`)
      .then((data) => setOrders(data.orders))
      .catch((err) =>
        setFeedback(errorMessage(te, (err as ApiClientError).code))
      )
      .finally(() => setLoading(false));
  }, [month, supplierId, te]);

  useEffect(() => {
    apiFetch<{ suppliers: SupplierDTO[] }>("/api/suppliers")
      .then((data) => setSuppliers(data.suppliers))
      .catch(() => undefined);
  }, []);

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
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

      {feedback && (
        <p className="mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          {feedback}
        </p>
      )}

      <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            <tr>
              <th className="px-4 py-3">{t("date")}</th>
              <th className="px-4 py-3">{t("supplier")}</th>
              <th className="px-4 py-3">{t("lines")}</th>
              <th className="px-4 py-3">{t("currency")}</th>
              <th className="px-4 py-3">{t("total")}</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                  {tc("loading")}
                </td>
              </tr>
            )}
            {!loading && orders.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                  {month || supplierId ? t("noResults") : t("empty")}
                </td>
              </tr>
            )}
            {orders.map((o) => (
              <tr
                key={o.id}
                className="border-b border-zinc-100 last:border-0 hover:bg-zinc-50 dark:border-zinc-900 dark:hover:bg-zinc-900/50"
              >
                <td className="px-4 py-3">
                  <Link href={`/purchases/${o.id}`} className="font-medium text-zinc-900 hover:underline dark:text-zinc-100">
                    {o.orderDate}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <Link href={`/purchases/${o.id}`} className="hover:underline">
                    {displayName(locale, o.supplier)}
                  </Link>
                </td>
                <td className="px-4 py-3">{t("linesCount", { count: o._count.lines })}</td>
                <td className="px-4 py-3">
                  {o.currency}
                  {o.currency !== baseCurrency && (
                    <span className="ml-1 text-xs text-zinc-500">@ {Number(o.exchangeRateToBase).toFixed(4)}</span>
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
