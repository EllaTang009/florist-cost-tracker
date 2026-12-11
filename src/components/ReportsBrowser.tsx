"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { displayName, errorMessage } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/currency";
import type {
  ByCategoryReport,
  ByItemRow,
  ByProductRow,
  BySupplierRow,
  ItemDTO,
  ItemHistoryReport,
  SubcategoryDTO,
  TrendRow,
} from "@/lib/types";

// Cost reports: month-range picker + views (by item, by category, by
// supplier, by product profit, trend chart, per-item cost history).
// All numbers come from /api/reports/* (SQL aggregation server-side).

type Money = (v: number) => string;
type MonthLabel = (m: string) => string;
type Tab = "items" | "categories" | "suppliers" | "products" | "trend" | "history";

const CHART_FLOWER = "#e11d48";
const CHART_SUPPLY = "#52525b";
const CHART_FEES = "#f59e0b";

export default function ReportsBrowser({ baseCurrency }: { baseCurrency: string }) {
  const t = useTranslations("reports");
  const locale = useLocale();

  const today = new Date().toISOString().slice(0, 7);
  const [from, setFrom] = useState(shift(today, -2));
  const [to, setTo] = useState(today);
  const [tab, setTab] = useState<Tab>("items");

  const money: Money = (v) => formatMoney(v, baseCurrency as Currency, locale);
  const monthLabel: MonthLabel = (m) =>
    new Intl.DateTimeFormat(locale.startsWith("zh") ? "zh-CN" : "en-US", {
      year: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(new Date(`${m}-01T00:00:00Z`));

  const [subcategories, setSubcategories] = useState<SubcategoryDTO[]>([]);
  useEffect(() => {
    apiFetch<{ subcategories: SubcategoryDTO[] }>("/api/subcategories")
      .then((d) => setSubcategories(d.subcategories))
      .catch(() => undefined);
  }, []);

  const tabs: { key: Tab; label: string }[] = [
    { key: "items", label: t("tabItems") },
    { key: "categories", label: t("tabCategories") },
    { key: "suppliers", label: t("tabSuppliers") },
    { key: "products", label: t("tabProducts") },
    { key: "trend", label: t("tabTrend") },
    { key: "history", label: t("tabHistory") },
  ];

  const rangeValid = !!from && !!to && from <= to;

  return (
    <div className="mt-6">
      <div className="z-20 bg-zinc-50 py-2 dark:bg-black md:sticky md:top-[8rem]">
      {/* month / month-range picker */}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">
            {t("fromMonth")}
          </label>
          <input
            type="month"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
            className="mt-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">
            {t("toMonth")}
          </label>
          <input
            type="month"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
            className="mt-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Preset
            onClick={() => {
              setFrom(today);
              setTo(today);
            }}
          >
            {t("presetThis")}
          </Preset>
          <Preset
            onClick={() => {
              setFrom(shift(today, -2));
              setTo(today);
            }}
          >
            {t("preset3")}
          </Preset>
          <Preset
            onClick={() => {
              setFrom(shift(today, -11));
              setTo(today);
            }}
          >
            {t("preset12")}
          </Preset>
        </div>
      </div>

      {/* view tabs */}
      <div className="mt-4 flex flex-wrap gap-2" role="tablist">
        {tabs.map((x) => (
          <button
            key={x.key}
            type="button"
            role="tab"
            aria-selected={tab === x.key}
            onClick={() => setTab(x.key)}
            className={
              tab === x.key
                ? "rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "rounded-full border border-zinc-300 px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            }
          >
            {x.label}
          </button>
        ))}
        </div>
      </div>

      {!rangeValid ? (
        <p className="mt-6 text-sm text-zinc-500">{t("rangeInvalid")}</p>
      ) : tab === "items" ? (
        <ItemsTab
          key={`i-${from}-${to}`}
          from={from}
          to={to}
          money={money}
          monthLabel={monthLabel}
          locale={locale}
          subcategories={subcategories}
        />
      ) : tab === "categories" ? (
        <CategoriesTab key={`c-${from}-${to}`} from={from} to={to} money={money} monthLabel={monthLabel} locale={locale} />
      ) : tab === "suppliers" ? (
        <SuppliersTab key={`s-${from}-${to}`} from={from} to={to} money={money} monthLabel={monthLabel} locale={locale} />
      ) : tab === "products" ? (
        <ProductsTab key={`pr-${from}-${to}`} from={from} to={to} money={money} monthLabel={monthLabel} locale={locale} />
      ) : tab === "trend" ? (
        <TrendTab key={`t-${to}`} to={to} money={money} monthLabel={monthLabel} />
      ) : (
        <HistoryTab key={`h-${to}`} to={to} money={money} monthLabel={monthLabel} locale={locale} />
      )}
    </div>
  );
}

function shift(month: string, delta: number): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
}

function Preset({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
    >
      {children}
    </button>
  );
}

// ---------- shared shells ----------

function TableShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-200 bg-white lg:overflow-visible dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center justify-between px-4 pt-3">
        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{title}</p>
      </div>
      <div className="mt-2 pb-1">{children}</div>
    </div>
  );
}

function EmptyRow({ colSpan }: { colSpan: number }) {
  const t = useTranslations("reports");
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-8 text-center text-zinc-500">
        {t("emptyReport")}
      </td>
    </tr>
  );
}

function Card({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</p>
      <div className={`mt-2 ${strong ? "text-2xl font-semibold" : "text-xl font-medium"}`}>{value}</div>
    </div>
  );
}

function useApiError(): [string | null, (err: unknown) => void] {
  const te = useTranslations();
  const [error, setError] = useState<string | null>(null);
  const set = (err: unknown) => setError(errorMessage(te, (err as ApiClientError).code));
  return [error, set];
}

// ---------- 3a. by item (sortable, filterable) ----------

type SortKey = "name" | "qty" | "avg" | "spend" | "purchases";

function ItemsTab({
  from,
  to,
  money,
  monthLabel,
  locale,
  subcategories,
}: {
  from: string;
  to: string;
  money: Money;
  monthLabel: MonthLabel;
  locale: string;
  subcategories: SubcategoryDTO[];
}) {
  const t = useTranslations("reports");
  const tu = useTranslations("units");
  const tc = useTranslations("common");
  const [rows, setRows] = useState<ByItemRow[] | null>(null);
  const [error, setError] = useApiError();
  const [category, setCategory] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "spend", desc: true });
  const loading = rows === null;

  useEffect(() => {
    const params = new URLSearchParams({ from, to });
    if (category) params.set("category", category);
    if (subcategoryId) params.set("subcategoryId", subcategoryId);
    apiFetch<{ rows: ByItemRow[] }>(`/api/reports/by-item?${params}`)
      .then((d) => setRows(d.rows))
      .catch((err) => {
        setError(err);
        setRows([]);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, category, subcategoryId]);

  const sorted = useMemo(() => {
    if (!rows) return null;
    const arr = [...rows];
    const { key, desc } = sort;
    arr.sort((a, b) => {
      if (key === "name") {
        const na = displayName(locale, a);
        const nb = displayName(locale, b);
        return (na > nb ? 1 : na < nb ? -1 : 0) * (desc ? 1 : -1);
      }
      return ((a[key] as number) - (b[key] as number)) * (desc ? 1 : -1);
    });
    return arr;
  }, [rows, sort, locale]);

  function th(key: SortKey, label: string, right = false) {
    const active = sort.key === key;
    return (
      <th className={`bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 ${right ? "text-right" : ""}`}>
        <button
          type="button"
          onClick={() => setSort({ key, desc: active ? !sort.desc : true })}
          className={`uppercase tracking-wide ${active ? "font-semibold text-zinc-900 dark:text-zinc-100" : ""}`}
        >
          {label}
          {active && <span aria-hidden> {sort.desc ? "↓" : "↑"}</span>}
        </button>
      </th>
    );
  }

  return (
    <div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setSubcategoryId("");
          }}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        >
          <option value="">{t("allCategories")}</option>
          <option value="FLOWER">{t("cat_FLOWER")}</option>
          <option value="SUPPLY">{t("cat_SUPPLY")}</option>
        </select>
        <select
          value={subcategoryId}
          onChange={(e) => setSubcategoryId(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        >
          <option value="">{t("allSubcategories")}</option>
          {subcategories
            .filter((s) => !category || s.category === category)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {displayName(locale, s)}
              </option>
            ))}
        </select>
      </div>

      {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!error && loading && <p className="mt-4 text-sm text-zinc-400">{tc("loading")}</p>}
      <TableShell title={`${t("tabItems")} · ${monthLabel(from)} – ${monthLabel(to)}`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
            <tr>
              {th("name", t("colItem"))}
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950">{t("colSubcategory")}</th>
              {th("qty", t("colQty"), true)}
              {th("spend", t("colSpend"), true)}
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colSpendCny")}</th>
              {th("avg", t("colAvg"), true)}
              {th("purchases", t("colPurchases"), true)}
            </tr>
          </thead>
          <tbody>
            {sorted && sorted.length === 0 && <EmptyRow colSpan={7} />}
            {sorted?.map((r) => (
              <tr key={r.itemId} className="border-b border-zinc-100 last:border-0 dark:border-zinc-900">
                <td className="px-4 py-2 font-medium">{displayName(locale, r)}</td>
                <td className="px-4 py-2 text-zinc-500">
                  {r.subcategoryId
                    ? displayName(locale, { nameZh: r.subcategoryNameZh, nameEn: r.subcategoryNameEn })
                    : "—"}
                </td>
                <td className="px-4 py-2 text-right">
                  {Number(r.qty.toFixed(2))} {tu(r.baseUnit)}
                </td>
                <td className="px-4 py-2 text-right font-medium">{money(r.spend)}</td>
                <td className="px-4 py-2 text-right text-zinc-500">
                  {r.spendCny ? `¥${r.spendCny.toFixed(2)}` : "—"}
                </td>
                <td className="px-4 py-2 text-right">{money(r.avg)}</td>
                <td className="px-4 py-2 text-right">{r.purchases}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>
    </div>
  );
}

// ---------- 3b. by category / subcategory ----------

function CategoriesTab({
  from,
  to,
  money,
  monthLabel,
  locale,
}: {
  from: string;
  to: string;
  money: Money;
  monthLabel: MonthLabel;
  locale: string;
}) {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const [report, setReport] = useState<ByCategoryReport | null>(null);
  const [error, setError] = useApiError();
  const loading = report === null;

  useEffect(() => {
    apiFetch<{ report: ByCategoryReport }>(`/api/reports/by-category?from=${from}&to=${to}`)
      .then((d) => setReport(d.report))
      .catch((err) => {
        setError(err);
        setReport(null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  return (
    <div>
      {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!error && loading && <p className="mt-4 text-sm text-zinc-400">{tc("loading")}</p>}
      {report && (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card label={t("cat_FLOWER")} value={money(report.flower)} />
            <Card label={t("cat_SUPPLY")} value={money(report.supply)} />
            <Card label={t("colFees")} value={money(report.fees)} />
            <Card label={t("colTotal")} value={money(report.total)} strong />
          </div>
          <TableShell title={`${t("tabCategories")} · ${monthLabel(from)} – ${monthLabel(to)}`}>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
                <tr>
                  <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950">{t("colSubcategory")}</th>
                  <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colSpend")}</th>
                </tr>
              </thead>
              <tbody>
                {report.subcategories.length === 0 && <EmptyRow colSpan={2} />}
                {report.subcategories.map((s) => (
                  <tr key={s.id ?? "none"} className="border-b border-zinc-100 last:border-0 dark:border-zinc-900">
                    <td className="px-4 py-2">{s.id ? displayName(locale, s) : t("subcatNone")}</td>
                    <td className="px-4 py-2 text-right">{money(s.spend)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableShell>
        </>
      )}
    </div>
  );
}

// ---------- 3c. by supplier ----------

function SuppliersTab({
  from,
  to,
  money,
  monthLabel,
  locale,
}: {
  from: string;
  to: string;
  money: Money;
  monthLabel: MonthLabel;
  locale: string;
}) {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const [rows, setRows] = useState<BySupplierRow[] | null>(null);
  const loading = rows === null;
  const [error, setError] = useApiError();

  useEffect(() => {
    apiFetch<{ rows: BySupplierRow[] }>(`/api/reports/by-supplier?from=${from}&to=${to}`)
      .then((d) => setRows(d.rows))
      .catch((err) => {
        setError(err);
        setRows([]);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  return (
    <div>
      {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!error && loading && <p className="mt-4 text-sm text-zinc-400">{tc("loading")}</p>}
      <TableShell title={`${t("tabSuppliers")} · ${monthLabel(from)} – ${monthLabel(to)}`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
            <tr>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950">{t("colSupplier")}</th>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colSpend")}</th>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colSpendCny")}</th>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colShare")}</th>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colOrders")}</th>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colSavings")}</th>
            </tr>
          </thead>
          <tbody>
            {rows && rows.length === 0 && <EmptyRow colSpan={6} />}
            {rows?.map((r) => (
              <tr key={r.supplierId} className="border-b border-zinc-100 last:border-0 dark:border-zinc-900">
                <td className="px-4 py-2 font-medium">{displayName(locale, r)}</td>
                <td className="px-4 py-2 text-right font-medium">{money(r.spend)}</td>
                <td className="px-4 py-2 text-right text-zinc-500">
                  {r.spendCny ? `¥${r.spendCny.toFixed(2)}` : "—"}
                </td>
                <td className="px-4 py-2 text-right">{r.share.toFixed(1)}%</td>
                <td className="px-4 py-2 text-right">{r.orders}</td>
                <td className="px-4 py-2 text-right text-emerald-600 dark:text-emerald-400">
                  {r.savings > 0 ? `−${money(r.savings)}` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>
    </div>
  );
}

// ---------- 3d. products (profit per bouquet) ----------

function ProductsTab({
  from,
  to,
  money,
  monthLabel,
  locale,
}: {
  from: string;
  to: string;
  money: Money;
  monthLabel: MonthLabel;
  locale: string;
}) {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const [rows, setRows] = useState<ByProductRow[] | null>(null);
  const loading = rows === null;
  const [error, setError] = useApiError();

  useEffect(() => {
    apiFetch<{ rows: ByProductRow[] }>(`/api/reports/by-product?from=${from}-01&to=${to}-01`)
      .then((d) => setRows(d.rows))
      .catch((err) => {
        setError(err);
        setRows([]);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  const sorted = rows
    ? [...rows].sort((a, b) => (b.marginPct ?? -999) - (a.marginPct ?? -999))
    : null;
  const best = sorted && sorted.length > 0 ? sorted[0] : null;
  const worst = sorted && sorted.length > 1 ? sorted[sorted.length - 1] : null;

  return (
    <div>
      {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!error && loading && <p className="mt-4 text-sm text-zinc-400">{tc("loading")}</p>}
      {best && worst && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Card label={t("bestMargin")} value={`${displayName(locale, best)} · ${(best.marginPct ?? 0).toFixed(1)}%`} />
          <Card label={t("worstMargin")} value={`${displayName(locale, worst)} · ${(worst.marginPct ?? 0).toFixed(1)}%`} />
        </div>
      )}
      <TableShell title={`${t("tabProducts")} · ${monthLabel(from)} – ${monthLabel(to)}`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
            <tr>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950">{t("colProduct")}</th>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colQty")}</th>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colRevenue")}</th>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colCogs")}</th>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colProfit")}</th>
              <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colMargin")}</th>
            </tr>
          </thead>
          <tbody>
            {rows && rows.length === 0 && <EmptyRow colSpan={6} />}
            {rows?.map((r) => (
              <tr key={r.productId} className="border-b border-zinc-100 last:border-0 dark:border-zinc-900">
                <td className="px-4 py-2 font-medium">{displayName(locale, r)}</td>
                <td className="px-4 py-2 text-right">{r.qty}</td>
                <td className="px-4 py-2 text-right">{money(r.revenue)}</td>
                <td className="px-4 py-2 text-right text-zinc-500">{money(r.cogs)}</td>
                <td className={`px-4 py-2 text-right font-medium ${r.profit < 0 ? "text-red-600 dark:text-red-400" : ""}`}>
                  {money(r.profit)}
                </td>
                <td className="px-4 py-2 text-right">{r.marginPct == null ? "—" : `${r.marginPct.toFixed(1)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>
    </div>
  );
}

// ---------- 3e. trend (stacked monthly bars) ----------

function TrendTab({ to, money, monthLabel }: { to: string; money: Money; monthLabel: MonthLabel }) {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const [months, setMonths] = useState<6 | 12>(12);
  const [rows, setRows] = useState<TrendRow[] | null>(null);
  const [error, setError] = useApiError();
  const loading = rows === null;

  useEffect(() => {
    apiFetch<{ rows: TrendRow[] }>(`/api/reports/trend?months=${months}&endMonth=${to}`)
      .then((d) => setRows(d.rows))
      .catch((err) => {
        setError(err);
        setRows([]);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [months, to]);

  return (
    <div>
      {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!error && loading && <p className="mt-4 text-sm text-zinc-400">{tc("loading")}</p>}
      <div className="mt-4 flex gap-2">
        {([6, 12] as const).map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setMonths(n)}
            className={
              months === n
                ? "rounded-full bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "rounded-full border border-zinc-300 px-4 py-1.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            }
          >
            {n === 6 ? t("months6") : t("months12")}
          </button>
        ))}
      </div>
      {rows && (
        <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div style={{ width: "100%", height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#d4d4d8" />
                <XAxis dataKey="month" tickFormatter={monthLabel} fontSize={11} />
                <YAxis tickFormatter={(v: number) => `$${v}`} fontSize={11} width={56} />
                <Tooltip
                  formatter={(value) => money(Number(value))}
                  labelFormatter={(m) => monthLabel(String(m))}
                />
                <Legend />
                <Bar dataKey="flower" stackId="a" name={t("cat_FLOWER")} fill={CHART_FLOWER} />
                <Bar dataKey="supply" stackId="a" name={t("cat_SUPPLY")} fill={CHART_SUPPLY} />
                <Bar dataKey="fees" stackId="a" name={t("colFees")} fill={CHART_FEES} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-center text-xs text-zinc-400">{t("trendNote")}</p>
        </div>
      )}
      {rows && rows.length > 0 && (
        <TableShell title={t("tabTrend")}>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
              <tr>
                <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950">{t("colMonth")}</th>
                <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("cat_FLOWER")}</th>
                <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("cat_SUPPLY")}</th>
                <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colFees")}</th>
                <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colTotal")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.month} className="border-b border-zinc-100 last:border-0 dark:border-zinc-900">
                  <td className="px-4 py-2 font-medium">{monthLabel(r.month)}</td>
                  <td className="px-4 py-2 text-right">{money(r.flower)}</td>
                  <td className="px-4 py-2 text-right">{money(r.supply)}</td>
                  <td className="px-4 py-2 text-right">{money(r.fees)}</td>
                  <td className="px-4 py-2 text-right font-medium">{money(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableShell>
      )}
    </div>
  );
}

// ---------- 3e. cost-per-base-unit history for one item ----------

function HistoryTab({ to, money, monthLabel, locale }: { to: string; money: Money; monthLabel: MonthLabel; locale: string }) {
  const t = useTranslations("reports");
  const tu = useTranslations("units");
  const tc = useTranslations("common");
  const [items, setItems] = useState<ItemDTO[]>([]);
  const [itemId, setItemId] = useState("");
  const [months, setMonths] = useState<6 | 12>(12);
  const [report, setReport] = useState<ItemHistoryReport | null>(null);
  const [error, setError] = useApiError();
  const loading = itemId !== "" && report === null;

  useEffect(() => {
    apiFetch<{ items: ItemDTO[] }>("/api/items")
      .then((d) => setItems(d.items))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!itemId) return;
    let cancelled = false;
    apiFetch<{ report: ItemHistoryReport }>(`/api/reports/item-history?itemId=${itemId}&months=${months}&endMonth=${to}`)
      .then((d) => {
        if (!cancelled) setReport(d.report);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err);
          setReport(null);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId, months, to]);

  return (
    <div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <select
          value={itemId}
          onChange={(e) => setItemId(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        >
          <option value="">{t("historyPick")}</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {displayName(locale, i)}
            </option>
          ))}
        </select>
        {(["6", "12"] as const).map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setMonths(Number(n) as 6 | 12)}
            className={
              months === Number(n)
                ? "rounded-full bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "rounded-full border border-zinc-300 px-4 py-1.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            }
          >
            {n === "6" ? t("months6") : t("months12")}
          </button>
        ))}
      </div>

      {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!error && loading && <p className="mt-4 text-sm text-zinc-400">{tc("loading")}</p>}

      {report && report.months.length > 0 && (
        <>
          <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              {displayName(locale, report.item)} · {t("colAvg")} ({tu(report.item.baseUnit)})
            </p>
            <div style={{ width: "100%", height: 260 }} className="mt-2">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={report.months} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#d4d4d8" />
                  <XAxis dataKey="month" tickFormatter={monthLabel} fontSize={11} />
                  <YAxis tickFormatter={(v: number) => `$${v}`} fontSize={11} width={56} />
                  <Tooltip
                    formatter={(value) => money(Number(value))}
                    labelFormatter={(m) => monthLabel(String(m))}
                  />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="avg"
                    name={t("colAvg")}
                    stroke={CHART_FLOWER}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-center text-xs text-zinc-400">{t("historyNote")}</p>
          </div>

          <TableShell title={`${t("tabHistory")} · ${displayName(locale, report.item)}`}>
            <div className="overflow-x-auto lg:overflow-visible">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950">{t("colMonth")}</th>
                    <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colQty")}</th>
                    <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colSpend")}</th>
                    <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colAvg")}</th>
                    <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colAvgCny")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.months.map((m) => (
                    <tr key={m.month} className="border-b border-zinc-100 last:border-0 dark:border-zinc-900">
                      <td className="px-4 py-2 font-medium">{monthLabel(m.month)}</td>
                      <td className="px-4 py-2 text-right">
                        {Number(m.qty.toFixed(2))} {tu(report.item.baseUnit)}
                      </td>
                      <td className="px-4 py-2 text-right">{money(m.spend)}</td>
                      <td className="px-4 py-2 text-right font-medium">{money(m.avg)}</td>
                      <td className="px-4 py-2 text-right text-zinc-500">
                        {m.avgCny != null ? `¥${m.avgCny.toFixed(4)}` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TableShell>

          <TableShell title={t("historyBySupplier")}>
            <div className="overflow-x-auto lg:overflow-visible">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950">{t("colSupplier")}</th>
                    <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colOrders")}</th>
                    <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colQty")}</th>
                    <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colSpend")}</th>
                    <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colAvg")}</th>
                    <th className="bg-white px-4 py-2 lg:sticky lg:top-[15.5rem] z-10 dark:bg-zinc-950 text-right">{t("colAvgCny")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.suppliers.map((s) => (
                    <tr key={s.supplierId} className="border-b border-zinc-100 last:border-0 dark:border-zinc-900">
                      <td className="px-4 py-2 font-medium">{displayName(locale, s)}</td>
                      <td className="px-4 py-2 text-right">{s.orders}</td>
                      <td className="px-4 py-2 text-right">
                        {Number(s.qty.toFixed(2))} {tu(report.item.baseUnit)}
                      </td>
                      <td className="px-4 py-2 text-right">{money(s.spend)}</td>
                      <td className="px-4 py-2 text-right font-medium">{money(s.avg)}</td>
                      <td className="px-4 py-2 text-right text-zinc-500">
                        {s.avgCny != null ? `¥${s.avgCny.toFixed(4)}` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TableShell>
        </>
      )}

      {report && report.months.length === 0 && (
        <p className="mt-4 rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-8 text-center text-zinc-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400">
          {t("historyNoPurchases")}
        </p>
      )}
    </div>
  );
}
