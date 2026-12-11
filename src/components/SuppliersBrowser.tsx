"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { errorMessage, hasZhText } from "@/lib/format";
import type { SupplierDTO } from "@/lib/types";

const input =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const label = "block text-xs font-medium text-zinc-600 dark:text-zinc-400";

type Feedback = { kind: "info" | "error"; text: string } | null;

export default function SuppliersBrowser() {
  const t = useTranslations("suppliers");
  const tc = useTranslations("common");
  const te = useTranslations();

  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [showInactive, setShowInactive] = useState(true);
  // client-side: focus suppliers whose name is not Chinese yet (e.g. ones
  // created from an English receipt header)
  const [missingZhOnly, setMissingZhOnly] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [editing, setEditing] = useState<SupplierDTO | "new" | null>(null);

  useEffect(() => {
    apiFetch<{ suppliers: SupplierDTO[] }>(
      `/api/suppliers?includeInactive=${showInactive ? 1 : 0}`
    )
      .then((data) => setSuppliers(data.suppliers))
      .catch((err) =>
        setFeedback({ kind: "error", text: errorMessage(te, (err as ApiClientError).code) })
      )
      .finally(() => setLoading(false));
  }, [showInactive, te, reloadKey]);

  function closeForm() {
    setEditing(null);
  }

  function onSaved(msg: string) {
    setEditing(null);
    setFeedback({ kind: "info", text: msg });
    setReloadKey((k) => k + 1);
  }

  async function toggleActive(s: SupplierDTO) {
    setFeedback(null);
    try {
      await apiFetch(`/api/suppliers/${s.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !s.isActive }),
      });
      setFeedback({ kind: "info", text: s.isActive ? t("deactivated") : t("activated") });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setFeedback({ kind: "error", text: errorMessage(te, (err as ApiClientError).code) });
    }
  }

  return (
    <div className="mt-6">
      <div className="z-20 bg-zinc-50 py-2 dark:bg-black md:sticky md:top-[8rem]">
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="h-4 w-4"
            />
            {tc("inactive")}
          </label>
          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={missingZhOnly}
              onChange={(e) => setMissingZhOnly(e.target.checked)}
              className="h-4 w-4"
            />
            {t("filterMissingZh")}
          </label>
        </div>
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {t("new")}
        </button>
      </div>

      {feedback && (
        <p
          className={
            feedback.kind === "error"
              ? "mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
              : "mt-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300"
          }
        >
          {feedback.text}
        </p>
      )}

      {editing && (
        <SupplierForm
          supplier={editing === "new" ? null : editing}
          onSaved={onSaved}
          onCancel={closeForm}
        />
      )}

      <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-200 bg-white lg:overflow-visible dark:border-zinc-800 dark:bg-zinc-950">
        <table className="w-full text-left text-sm lg:rounded-lg">
          <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            <tr>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("name")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("nameEn")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("type")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("defaultCurrency")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("phone")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{t("status")}</th>
              <th className="bg-white px-4 py-3 lg:sticky lg:top-[11.5rem] z-10 dark:bg-zinc-950">{tc("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {!loading && (missingZhOnly ? suppliers.filter((s) => !hasZhText(s.name)) : suppliers).length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-zinc-500">
                  {missingZhOnly ? t("noResults") : t("empty")}
                </td>
              </tr>
            )}
            {loading && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-zinc-500">
                  {tc("loading")}
                </td>
              </tr>
            )}
            {(missingZhOnly ? suppliers.filter((s) => !hasZhText(s.name)) : suppliers).map((s) => (
              <tr
                key={s.id}
                className={
                  s.isActive
                    ? "border-b border-zinc-100 last:border-0 dark:border-zinc-900"
                    : "border-b border-zinc-100 text-zinc-400 last:border-0 dark:border-zinc-900 dark:text-zinc-500"
                }
              >
                <td className="px-4 py-3 font-medium">
                  {s.name ?? "—"}
                  {!hasZhText(s.name) && (
                    <span className="ml-2 inline-block rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-normal text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      {t("noZhName")}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">{s.nameEn ?? "—"}</td>
                <td className="px-4 py-3">{t(`type_${s.type}`)}</td>
                <td className="px-4 py-3">{s.defaultCurrency ?? "—"}</td>
                <td className="px-4 py-3">{s.phone ?? "—"}</td>
                <td className="px-4 py-3">
                  {s.isActive ? tc("active") : tc("inactive")}
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(s)}
                      className="rounded-lg border border-zinc-300 px-3 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      {tc("edit")}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleActive(s)}
                      className="rounded-lg border border-zinc-300 px-3 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      {s.isActive ? tc("deactivate") : tc("activate")}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
function SupplierForm({
  supplier,
  onSaved,
  onCancel,
}: {
  supplier: SupplierDTO | null;
  onSaved: (msg: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("suppliers");
  const tc = useTranslations("common");
  const te = useTranslations();
  const [form, setForm] = useState({
    name: supplier?.name ?? "",
    nameEn: supplier?.nameEn ?? "",
    type: supplier?.type ?? "FLOWER_MARKET",
    platform: supplier?.platform ?? "",
    defaultCurrency: supplier?.defaultCurrency ?? "USD",
    phone: supplier?.phone ?? "",
    notes: supplier?.notes ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = JSON.stringify({
        name: form.name || null,
        nameEn: form.nameEn || null,
        type: form.type,
        platform: form.type === "ONLINE_STORE" ? form.platform || null : null,
        defaultCurrency: form.defaultCurrency || null,
        phone: form.phone || null,
        notes: form.notes || null,
        ...(supplier ? {} : { isActive: true }),
      });
      if (supplier) {
        await apiFetch(`/api/suppliers/${supplier.id}`, { method: "PATCH", body });
        onSaved(t("updated"));
      } else {
        await apiFetch("/api/suppliers", { method: "POST", body });
        onSaved(t("created"));
      }
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950"
    >
      <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
        {supplier ? t("editTitle") : t("new")}
      </h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label}>{t("name")}</label>
          <input
            className={input}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <p className="mt-1 text-xs text-zinc-400">{t("nameHint")}</p>
        </div>
        <div>
          <label className={label}>{t("nameEn")}</label>
          <input
            className={input}
            value={form.nameEn}
            onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
          />
        </div>
        <div>
          <label className={label}>{t("type")}</label>
          <select
            className={input}
            value={form.type}
            onChange={(e) => setForm({ ...form, type: e.target.value as SupplierDTO["type"] })}
          >
            <option value="FLOWER_MARKET">{t("type_FLOWER_MARKET")}</option>
            <option value="SUPPLY_VENDOR">{t("type_SUPPLY_VENDOR")}</option>
            <option value="ONLINE_STORE">{t("type_ONLINE_STORE")}</option>
          </select>
        </div>
        {form.type === "ONLINE_STORE" && (
          <div>
            <label className={label}>{t("platform")}</label>
            <input
              className={input}
              value={form.platform}
              placeholder={t("platformPlaceholder")}
              onChange={(e) => setForm({ ...form, platform: e.target.value })}
            />
          </div>
        )}
        <div>
          <label className={label}>{t("defaultCurrency")}</label>
          <select
            className={input}
            value={form.defaultCurrency}
            onChange={(e) => setForm({ ...form, defaultCurrency: e.target.value })}
          >
            <option value="USD">{t("currency_USD")}</option>
            <option value="CNY">{t("currency_CNY")}</option>
          </select>
        </div>
        <div>
          <label className={label}>{t("phone")}</label>
          <input
            className={input}
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </div>
        <div className="sm:col-span-2">
          <label className={label}>{t("notes")}</label>
          <textarea
            className={input}
            rows={2}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </div>
      </div>
      {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="mt-4 flex gap-3">
        <button
          type="submit"
          disabled={saving || (!form.name.trim() && !form.nameEn.trim())}
          className="rounded-full bg-zinc-900 px-5 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {tc("save")}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full border border-zinc-300 px-5 py-2 text-sm text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {tc("cancel")}
        </button>
      </div>
    </form>
  );
}
