"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { displayName, errorMessage } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/currency";
import type { MonthSummary } from "@/lib/types";

// Dashboard for the current month: totals, change vs last month, order
// counts (scan vs manual), top-5 flowers, and the big scan shortcut.
export default function DashboardHome({ baseCurrency }: { baseCurrency: string }) {
  const t = useTranslations("home");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();

  const [summary, setSummary] = useState<MonthSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const month = new Date().toISOString().slice(0, 7);
    apiFetch<{ summary: MonthSummary }>(`/api/reports/summary?month=${month}`)
      .then((d) => setSummary(d.summary))
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)))
      .finally(() => setLoading(false));
  }, [te]);

  const money = (v: number) => formatMoney(v, baseCurrency as Currency, locale);

  function changeLine(pct: number | null) {
    if (pct == null) return null;
    const sign = pct > 0 ? "+" : "";
    const cls =
      pct > 0
        ? "text-red-600 dark:text-red-400" // spending MORE than last month
        : pct < 0
          ? "text-emerald-600 dark:text-emerald-400"
          : "text-zinc-500";
    return (
      <span className={`text-sm font-medium ${cls}`}>
        {sign}
        {pct.toFixed(1)}%{" "}
        <span className="font-normal text-zinc-500">{t("dashVsLastMonth")}</span>
      </span>
    );
  }

  const m = summary?.month;
  const empty = !loading && summary && (m?.orders ?? 0) === 0 && (m?.revenue ?? 0) === 0;

  const hasSalesFigures =
    summary != null &&
    (summary.month.revenue !== 0 ||
      summary.month.wastageCost !== 0 ||
      summary.month.stocktakeLoss !== 0);

  return (
    <div className="mt-6">
      {error && (
        <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
      {loading && <p className="mt-6 text-sm text-zinc-500">{tc("loading")}</p>}

      {empty && (
        <p className="rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-8 text-center text-zinc-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400">
          {t("dashNoData")}
        </p>
      )}

      {summary && (summary.month.orders > 0 || summary.month.revenue > 0) && (
        <>
          {/* profit row — sales vs COGS */}
          {hasSalesFigures && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card label={t("dashRevenue")}>
                <div className="text-2xl font-semibold">{money(summary.month.revenue)}</div>
              </Card>
              <Card label={t("dashCogs")}>
                <div className="text-2xl font-semibold">{money(summary.month.cogs)}</div>
              </Card>
              <Card label={t("dashGrossProfit")}>
                <div className="text-2xl font-semibold">
                  {money(summary.month.grossProfit)}
                  {summary.month.marginPct != null && (
                    <span className="ml-2 text-sm font-normal text-zinc-500">
                      {summary.month.marginPct.toFixed(1)}%
                    </span>
                  )}
                </div>
              </Card>
              <Card label={t("dashLosses")}>
                <div className="text-2xl font-semibold">
                  {money(summary.month.wastageCost + summary.month.stocktakeLoss)}
                </div>
                <div className="mt-1 text-xs text-zinc-500">
                  {t("dashWastageShort")}: {money(summary.month.wastageCost)} ·{" "}
                  {t("dashStocktakeShort")}: {money(summary.month.stocktakeLoss)}
                </div>
              </Card>
            </div>
          )}

          {/* cost cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card label={t("dashTotal")}>
              <div className="text-2xl font-semibold">{money(summary.month.total)}</div>
              <div className="mt-1">{changeLine(summary.changePct)}</div>
            </Card>
            <Card label={t("dashFlower")}>
              <div className="text-2xl font-semibold">{money(summary.month.flower)}</div>
            </Card>
            <Card label={t("dashSupply")}>
              <div className="text-2xl font-semibold">{money(summary.month.supply)}</div>
            </Card>
            <Card label={t("dashFees")}>
              <div className="text-2xl font-semibold">{money(summary.month.fees)}</div>
            </Card>
          </div>

          {/* orders + top flowers */}
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{t("dashOrders")}</p>
              <div className="mt-2 text-3xl font-semibold">{summary.month.orders}</div>
              <p className="mt-2 text-sm text-zinc-500">
                {t("dashScan")}: <span className="font-medium text-zinc-900 dark:text-zinc-100">{summary.month.ordersAI}</span>
                {" · "}
                {t("dashManual")}:{" "}
                <span className="font-medium text-zinc-900 dark:text-zinc-100">{summary.month.ordersManual}</span>
              </p>
              <div className="mt-4 space-y-2">
                <Link
                  href="/purchases/scan"
                  className="block w-full rounded-2xl bg-rose-600 px-6 py-4 text-center text-base font-semibold text-white shadow-sm transition-colors hover:bg-rose-700"
                >
                  {t("goScan")}
                </Link>
                <Link
                  href="/purchases/new"
                  className="block w-full rounded-2xl border border-zinc-300 px-6 py-3 text-center text-sm font-medium text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {t("dashNewOrder")}
                </Link>
              </div>
            </div>

            <div className="lg:col-span-2 overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex items-center justify-between px-5 pt-4">
                <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{t("dashTop")}</p>
                <Link href="/reports" className="text-xs text-zinc-500 hover:underline">
                  {t("dashAllReports")}
                </Link>
              </div>
              <table className="mt-2 w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-zinc-500">
                  <tr>
                    <th className="px-5 py-2">{t("dashItem")}</th>
                    <th className="px-5 py-2 text-right">{t("dashSpend")}</th>
                    <th className="px-5 py-2 text-right">{t("dashQty")}</th>
                    <th className="px-5 py-2 text-right">{t("dashAvgStem")}</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.month.topFlowers.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-5 py-4 text-center text-zinc-500">
                        —
                      </td>
                    </tr>
                  )}
                  {summary.month.topFlowers.map((f) => (
                    <tr key={f.itemId} className="border-t border-zinc-100 dark:border-zinc-900">
                      <td className="px-5 py-2 font-medium">
                        <Link href={`/reports?item=${f.itemId}`} className="hover:underline">
                          {displayName(locale, f)}
                        </Link>
                      </td>
                      <td className="px-5 py-2 text-right">{money(f.spend)}</td>
                      <td className="px-5 py-2 text-right text-zinc-500">{Number(f.qty.toFixed(1))}</td>
                      <td className="px-5 py-2 text-right">{money(f.avg)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Card({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</p>
      <div className="mt-2">{children}</div>
    </div>
  );
}
