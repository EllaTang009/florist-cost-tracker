-- Supplier invoice/receipt number (e.g. "Invoice #517046") for duplicate detection.
ALTER TABLE "purchase_orders" ADD COLUMN "invoiceNumber" TEXT;

-- Variant text that is NOT a unit (length/grade/color, e.g. "50CM", "WHITE")
-- and the per-unit list price before discount (display-only).
ALTER TABLE "purchase_lines" ADD COLUMN "attribute" TEXT,
ADD COLUMN "listPrice" DECIMAL(12,4);
