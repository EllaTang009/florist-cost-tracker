export type CurrencyCode = "USD" | "CNY";

export type SupplierDTO = {
  id: number;
  // nullable: US wholesale receipts only carry an English name
  name: string | null;
  nameEn: string | null;
  type: "FLOWER_MARKET" | "SUPPLY_VENDOR" | "ONLINE_STORE";
  platform: string | null;
  defaultCurrency: string | null;
  phone: string | null;
  notes: string | null;
  isActive: boolean;
};

export type SubcategoryLite = {
  id: number;
  nameZh: string | null;
  nameEn: string | null;
  category: "FLOWER" | "SUPPLY";
};

export type SubcategoryDTO = SubcategoryLite & {
  _count: { items: number };
};

export type ItemAliasDTO = {
  id: number;
  itemId: number;
  alias: string;
  aliasLower: string;
};

export type ItemDTO = {
  id: number;
  nameZh: string | null;
  nameEn: string | null;
  category: "FLOWER" | "SUPPLY";
  baseUnit: string;
  subcategoryId: number | null;
  defaultPurchaseUnit: string | null;
  defaultConversionFactor: string | null; // Prisma Decimal → string in JSON
  notes: string | null;
  isActive: boolean;
  subcategory: SubcategoryLite | null;
  aliases: ItemAliasDTO[];
};

// Purchase order rows are serialized with Decimal → string (see API routes).
export type PurchaseLineDTO = {
  id: number;
  itemId: number;
  rawItemName: string | null;
  rawUnit: string | null;
  attribute: string | null;
  quantity: string;
  purchaseUnit: string;
  conversionFactor: string;
  baseQuantity: string;
  unitPrice: string;
  listPrice: string | null;
  lineTotal: string;
  costPerBaseUnit: string;
  lineTotalBase: string;
  costPerBaseUnitBase: string;
  item: {
    id: number;
    nameZh: string | null;
    nameEn: string | null;
    baseUnit: string;
  };
};

export type ReceiptFileDTO = {
  id: number;
  storedPath: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  status: "UPLOADED" | "EXTRACTED" | "REVIEWED" | "FAILED";
  purchaseOrderId: number | null;
};

export type PurchaseOrderDTO = {
  id: number;
  supplierId: number;
  orderDate: string;
  source: "MANUAL" | "IMPORT" | "AI";
  invoiceNumber: string | null;
  currency: string;
  exchangeRateToBase: string;
  // rate provenance: "auto" (official month-start rate) | "manual" (owner
  // override) | "seed" (demo data) | null (orders from before this existed)
  rateSource: string | null;
  rateDate: string | null; // publication date of the rate (YYYY-MM-DD ISO)
  deliveryFee: string;
  otherFee: string;
  feesNote: string | null;
  subtotal: string;
  subtotalBase: string;
  deliveryFeeBase: string;
  otherFeeBase: string;
  totalBase: string;
  note: string | null;
  createdAt: string; // when the order was entered (ISO instant)
  supplier: {
    id: number;
    name: string;
    nameEn: string | null;
    type: "FLOWER_MARKET" | "SUPPLY_VENDOR" | "ONLINE_STORE";
    platform: string | null;
    defaultCurrency: string | null;
  };
  lines: PurchaseLineDTO[];
  receiptFiles: ReceiptFileDTO[];
};

export type PurchaseOrderListDTO = Omit<PurchaseOrderDTO, "lines"> & {
  _count: { lines: number };
};

// ---------- cost reports (JSON shapes of /api/reports/*) ----------
// All money is in the base currency (USD); spendCny / avgCny carry the
// ORIGINAL CNY amounts of CNY orders for display next to the USD value.

export type MonthTotals = {
  total: number;
  flower: number;
  supply: number;
  fees: number;
  orders: number;
  ordersAI: number;
  ordersManual: number;
};

export type TopFlowerRow = {
  itemId: number;
  nameZh: string | null;
  nameEn: string | null;
  spend: number;
  qty: number;
  avg: number;
};

export type MonthSummary = {
  month: MonthTotals & { topFlowers: TopFlowerRow[] };
  prevMonth: MonthTotals;
  // % change of total cost vs the previous month; null when the previous
  // month had no orders
  changePct: number | null;
};

export type ByItemRow = {
  itemId: number;
  nameZh: string | null;
  nameEn: string | null;
  baseUnit: string;
  category: string;
  subcategoryId: number | null;
  subcategoryNameZh: string | null;
  subcategoryNameEn: string | null;
  qty: number;
  spend: number;
  spendCny: number;
  purchases: number;
  avg: number;
};

export type ByCategoryReport = {
  flower: number;
  supply: number;
  fees: number;
  total: number;
  subcategories: { id: number | null; nameZh: string | null; nameEn: string | null; spend: number }[];
};

export type BySupplierRow = {
  supplierId: number;
  name: string | null;
  nameEn: string | null;
  spend: number;
  spendCny: number;
  orders: number;
  savings: number;
  share: number;
};

export type TrendRow = { month: string; flower: number; supply: number; fees: number; total: number };

export type ItemHistoryReport = {
  item: { id: number; nameZh: string | null; nameEn: string | null; baseUnit: string };
  months: { month: string; qty: number; spend: number; avg: number; avgCny: number | null }[];
  suppliers: {
    supplierId: number;
    name: string | null;
    nameEn: string | null;
    orders: number;
    qty: number;
    spend: number;
    avg: number;
    avgCny: number | null;
  }[];
};
