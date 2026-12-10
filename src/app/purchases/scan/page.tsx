import { getTranslations } from "next-intl/server";
import ReceiptScanClient from "@/components/ReceiptScanClient";
import { BASE_CURRENCY } from "@/lib/currency";

export default async function ScanPage() {
  const t = await getTranslations("scan");
  return (
    <div>
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t("title")}</h1>
      <p className="mt-1 text-sm text-zinc-500">{t("subtitle")}</p>
      <ReceiptScanClient
        baseCurrency={BASE_CURRENCY}
        aiEnabled={Boolean((process.env.AI_API_KEY ?? "").trim())}
      />
    </div>
  );
}
