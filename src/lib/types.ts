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
