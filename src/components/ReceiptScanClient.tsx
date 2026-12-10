"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/fetcher";
import { errorMessage } from "@/lib/format";
// Self-contained module (zod only) — do NOT import "@/lib/ai" here: the
// index pulls in the openai-compatible provider + prisma for the prompt.
import { MOCK_SCENARIOS } from "@/lib/ai/extraction";
import ReceiptReview from "@/components/ReceiptReview";
import { draftFromExtraction, type Draft } from "@/lib/receipt-draft";
import type { ItemDTO, SupplierDTO } from "@/lib/types";

type UploadedFile = { id: number; url: string; originalName: string; sizeBytes: number };

const scenarioIds = MOCK_SCENARIOS.map((s) => s.id);

export default function ReceiptScanClient({
  baseCurrency,
  aiEnabled,
}: {
  baseCurrency: string;
  aiEnabled: boolean;
}) {
  const t = useTranslations("scan");
  const tc = useTranslations("common");
  const te = useTranslations();
  const locale = useLocale();

  const [catalog, setCatalog] = useState<{
    suppliers: SupplierDTO[];
    items: ItemDTO[];
  } | null>(null);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [scenario, setScenario] = useState(scenarioIds[0]);
  const [grouping, setGrouping] = useState<"same" | "separate">("same");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const mock = !aiEnabled;

  // Catalog is needed while building drafts (supplier/item matching).
  useEffect(() => {
    Promise.all([
      apiFetch<{ suppliers: SupplierDTO[] }>("/api/suppliers"),
      apiFetch<{ items: ItemDTO[] }>("/api/items?includeInactive=1"),
    ])
      .then(([s, i]) => setCatalog({ suppliers: s.suppliers, items: i.items }))
      .catch((err) => setError(errorMessage(te, (err as ApiClientError).code)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function upload(selected: FileList | null) {
    if (!selected || selected.length === 0) return;
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      for (const f of Array.from(selected)) form.append("files", f);
      const res = await apiFetch<{ files: UploadedFile[] }>("/api/uploads", {
        method: "POST",
        body: form,
      });
      setFiles((prev) => [...prev, ...res.files]);
    } catch (err) {
      // Upload errors have no form fields to highlight — show the real
      // reason (size/type/no-file/server), never a generic field message.
      const e = err as ApiClientError;
      const detail = e.fields ? ` (${Object.values(e.fields)[0]})` : "";
      if (e.code === "VALIDATION") {
        setError(t("uploadFailed") + detail);
      } else {
        setError(errorMessage(te, e.code, e.params) + detail);
      }
    } finally {
      setUploading(false);
    }
  }

  async function extract() {
    if (!catalog || files.length === 0) return;
    setError(null);
    setExtracting(true);
    try {
      const today = new Date();
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      let nextKey = 1;
      const key = () => nextKey++;

      // Extract each file (one API call per ReceiptFile, raw output kept
      // server-side), then merge into drafts client-side.
      const results: { file: UploadedFile; extraction: Record<string, unknown> }[] = [];
      for (let i = 0; i < files.length; i++) {
        setProgress(t("extractingN", { n: i + 1, total: files.length }));
        const extraction = await apiFetch<{ extraction: Record<string, unknown> }>(
          `/api/uploads/${files[i].id}/extract`,
          {
            method: "POST",
            body: JSON.stringify({
              scenario: mock ? scenario : undefined,
              locale,
            }),
          }
        ).then((r) => r.extraction);
        results.push({ file: files[i], extraction });
      }

      if (grouping === "same" || files.length === 1) {
        // pages of ONE receipt: merge lines, first non-null fee fields
        const merged = results.reduce((acc, r, idx) => {
          if (idx === 0) return r.extraction;
          const e = r.extraction;
          return {
            ...acc,
            lines: [
              ...(acc.lines as Record<string, unknown>[]),
              ...(e.lines as Record<string, unknown>[]),
            ],
            shippingFee: acc.shippingFee ?? e.shippingFee,
            otherFee: acc.otherFee ?? e.otherFee,
            invoiceNumber: acc.invoiceNumber ?? e.invoiceNumber,
            receiptTotal: acc.receiptTotal ?? e.receiptTotal,
            totalSaved: acc.totalSaved ?? e.totalSaved,
            feesNote: acc.feesNote ?? e.feesNote,
            note: acc.note ?? e.note,
          };
        }, {} as Record<string, unknown>);
        const draft = draftFromExtraction(
          merged as Parameters<typeof draftFromExtraction>[0],
          results.map((r) => ({ id: r.file.id, url: r.file.url })),
          catalog.suppliers,
          catalog.items,
          baseCurrency,
          todayStr,
          key
        );
        setDrafts([draft]);
      } else {
        const list = results.map((r) =>
          draftFromExtraction(
            r.extraction as Parameters<typeof draftFromExtraction>[0],
            [{ id: r.file.id, url: r.file.url }],
            catalog.suppliers,
            catalog.items,
            baseCurrency,
            todayStr,
            key
          )
        );
        setDrafts(list);
      }
      setProgress("");
    } catch (err) {
      setError(errorMessage(te, (err as ApiClientError).code, (err as ApiClientError).params));
    } finally {
      setExtracting(false);
      setProgress("");
    }
  }

  function reset() {
    setFiles([]);
    setDrafts([]);
    setError(null);
  }

  if (drafts.length > 0) {
    return (
      <div>
        <button
          type="button"
          onClick={reset}
          className="text-sm text-zinc-500 hover:underline"
        >
          {t("startOver")}
        </button>
        <ReceiptReview
          drafts={drafts}
          setDrafts={setDrafts}
          baseCurrency={baseCurrency}
          mock={mock}
        />
      </div>
    );
  }

  return (
    <div className="mt-6">
      {mock && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
          <p className="font-medium">{t("demoBadge")}</p>
          <p className="mt-1 text-xs">{t("demoHint")}</p>
        </div>
      )}

      {/* step 1: pick scenario (mock only) */}
      {mock && (
        <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-sm font-medium">{t("scenarioLabel")}</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {MOCK_SCENARIOS.map((s) => (
              <label
                key={s.id}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-3 text-sm ${
                  scenario === s.id
                    ? "border-zinc-900 bg-zinc-50 dark:border-zinc-100 dark:bg-zinc-900"
                    : "border-zinc-300 dark:border-zinc-700"
                }`}
              >
                <input
                  type="radio"
                  name="scenario"
                  className="h-4 w-4"
                  checked={scenario === s.id}
                  onChange={() => setScenario(s.id)}
                />
                {locale.startsWith("zh") ? s.labelZh : s.labelEn}
              </label>
            ))}
          </div>
        </div>
      )}

      {/* step 2: photos — camera or gallery, large tap targets */}
      <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
        <p className="text-sm font-medium">{t("photosLabel")}</p>
        <p className="mt-1 text-xs text-zinc-500">{t("photosHint")}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className="rounded-xl bg-zinc-900 px-4 py-4 text-base font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            {t("takePhoto")}
          </button>
          <button
            type="button"
            onClick={() => galleryRef.current?.click()}
            className="rounded-xl border border-zinc-300 px-4 py-4 text-base font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            {t("chooseGallery")}
          </button>
        </div>
        <input
          ref={cameraRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            upload(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={galleryRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          multiple
          className="hidden"
          onChange={(e) => {
            upload(e.target.files);
            e.target.value = "";
          }}
        />

        {files.length > 0 && (
          <>
            <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {files.map((f) => (
                <div key={f.id} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={f.url}
                    alt={f.originalName}
                    className="h-20 w-full rounded-lg border border-zinc-200 object-cover dark:border-zinc-800"
                  />
                  <button
                    type="button"
                    aria-label={tc("remove")}
                    onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                    className="absolute -right-2 -top-2 h-6 w-6 rounded-full bg-zinc-900 text-xs text-white dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            {files.length > 1 && (
              <div className="mt-4">
                <p className="text-sm font-medium">{t("groupingLabel")}</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-3 text-sm ${
                      grouping === "same"
                        ? "border-zinc-900 bg-zinc-50 dark:border-zinc-100 dark:bg-zinc-900"
                        : "border-zinc-300 dark:border-zinc-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="grouping"
                      className="h-4 w-4"
                      checked={grouping === "same"}
                      onChange={() => setGrouping("same")}
                    />
                    {t("groupSame")}
                  </label>
                  <label
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-3 text-sm ${
                      grouping === "separate"
                        ? "border-zinc-900 bg-zinc-50 dark:border-zinc-100 dark:bg-zinc-900"
                        : "border-zinc-300 dark:border-zinc-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="grouping"
                      className="h-4 w-4"
                      checked={grouping === "separate"}
                      onChange={() => setGrouping("separate")}
                    />
                    {t("groupSeparate")}
                  </label>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {error && (
        <p className="mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          {error}{" "}
          <Link href="/purchases/new" className="underline">
            {t("manualInstead")}
          </Link>
        </p>
      )}

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          disabled={uploading || extracting || files.length === 0 || !catalog}
          onClick={extract}
          className="rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {extracting ? tc("loading") : t("extractNow")}
        </button>
        <span className="text-sm text-zinc-500">
          {uploading
            ? t("uploading")
            : progress || (files.length > 0 ? t("filesSelected", { n: files.length }) : "")}
        </span>
      </div>
    </div>
  );
}
