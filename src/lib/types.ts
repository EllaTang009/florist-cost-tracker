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
  lowStockThreshold: string | null; // Prisma Decimal → string in JSON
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
  // sales side (Phase 5) — revenue/COGS in the base currency
  revenue: number;
  cogs: number;
  grossProfit: number;
  marginPct: number | null; // gross profit ÷ revenue; null when no revenue
  wastageCost: number;
  stocktakeLoss: number;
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
  wastageCost: number;
  stocktakeLoss: number;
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

// ---------- Phase 5: products, sales, stock, wastage, stocktake ----------

// Book stock rows are built in stock.ts (numbers already mapped).
export type { StockRow } from "./stock.ts";

export type PhotoDTO = {
  id: number;
  url: string; // /api/photos/<id>/file
  originalName: string;
};

export type ProductLineDTO = {
  itemId: number;
  quantity: number; // base units
  item: { nameZh: string | null; nameEn: string | null; baseUnit: string };
};

// One size of a product ("Medium"/"Large"/"Standard"); the recipe and the
// price live here. needsRecipe = no recipe lines yet.
export type ProductVariantDTO = {
  id: number;
  title: string;
  price: number;
  compareAtPrice: number | null;
  available: boolean;
  isActive: boolean;
  shopifyVariantId: string | null;
  lines: ProductLineDTO[];
  recipeCost: number | null; // PARTIAL when some ingredients were never purchased (see missingItems)
  margin: number | null;
  marginPct: number | null;
  needsRecipe: boolean;
  // recipe items that have no purchase price yet — the cost above is partial
  missingItems: { itemId: number; nameZh: string | null; nameEn: string | null }[];
};

export type ProductDTO = {
  id: number;
  nameZh: string | null;
  nameEn: string | null;
  defaultPrice: number;
  isActive: boolean;
  shopifyId: string | null;
  handle: string | null;
  productUrl: string | null;
  imageUrl: string | null;
  description: string | null;
  lastSyncedAt: string | null;
  photo: PhotoDTO | null;
  variants: ProductVariantDTO[];
};

// Catalog entry mapped from the website (Shopify products.json).
export type ShopCatalogEntry = {
  shopifyId: string;
  handle: string;
  productUrl: string;
  nameEn: string | null;
  nameZh: string | null;
  imageUrl: string | null;
  description: string | null;
  variants: {
    shopifyVariantId: string;
    title: string;
    price: number;
    compareAtPrice: number | null;
    available: boolean;
  }[];
};

export type SaleLineDTO = {
  itemId: number;
  quantity: number;
  costPerUnit: number;
  costBase: number;
  item: { nameZh: string | null; nameEn: string | null; baseUnit: string };
};

export type SaleDTO = {
  id: number;
  saleDate: string;
  productId: number;
  productVariantId: number;
  product: { nameZh: string | null; nameEn: string | null };
  variant: { id: number; title: string };
  quantity: number;
  unitPrice: number;
  revenue: number;
  cogs: number;
  note: string | null;
  lines: SaleLineDTO[];
};

export type WastageRow = {
  id: number;
  wasteDate: string;
  itemId: number;
  item: { nameZh: string | null; nameEn: string | null; baseUnit: string };
  quantity: number;
  reason: string | null;
  costBase: number;
};

export type StocktakeLineDTO = {
  id: number;
  itemId: number;
  item: { nameZh: string | null; nameEn: string | null; baseUnit: string };
  bookQty: number;
  countedQty: number;
  diffQty: number;
  costPerUnit: number;
  costBase: number;
};

export type StocktakeDTO = {
  id: number;
  takeDate: string;
  status: "DRAFT" | "CONFIRMED";
  note: string | null;
  confirmedAt: string | null;
  photos: PhotoDTO[];
  lines: StocktakeLineDTO[];
};

export type StocktakeListRow = {
  id: number;
  takeDate: string;
  status: "DRAFT" | "CONFIRMED";
  note: string | null;
  lineCount: number;
  loss: number; // Σ shortfall cost
  gain: number; // Σ found-stock value (diff > 0)
};

// Profit per product over a report range.
export type ByProductRow = {
  productId: number;
  nameZh: string | null;
  nameEn: string | null;
  qty: number;
  revenue: number;
  cogs: number;
  profit: number;
  marginPct: number | null;
};
