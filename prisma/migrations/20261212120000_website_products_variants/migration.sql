-- Website catalog (Shopify) sync: recipes move from products to product
-- VARIANTS ("Standard" for every existing product), sales point at the
-- variant they sold, and products gain website provenance columns.
-- Existing data is preserved: every product keeps its recipe on a single
-- "Standard" variant, every existing sale lands on that variant.

-- CreateTable
CREATE TABLE "product_variants" (
    "id" SERIAL NOT NULL,
    "productId" INTEGER NOT NULL,
    "shopifyVariantId" TEXT,
    "title" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "compareAtPrice" DECIMAL(12,2),
    "available" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seen_website_products" (
    "id" SERIAL NOT NULL,
    "shopifyId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dismissedAt" TIMESTAMP(3),

    CONSTRAINT "seen_website_products_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- one "Standard" variant per existing product, priced at the product default
INSERT INTO "product_variants" ("productId", "title", "price", "isActive", "updatedAt")
SELECT "id", 'Standard', "defaultPrice", "isActive", CURRENT_TIMESTAMP FROM "products";

-- product_lines: move the recipe to the variant
ALTER TABLE "product_lines" ADD COLUMN "variantId" INTEGER;
UPDATE "product_lines" pl
SET "variantId" = pv."id"
FROM "product_variants" pv
WHERE pv."productId" = pl."productId";
ALTER TABLE "product_lines" ALTER COLUMN "variantId" SET NOT NULL;

-- DropForeignKey
ALTER TABLE "product_lines" DROP CONSTRAINT "product_lines_productId_fkey";

-- DropIndex
DROP INDEX "product_lines_productId_itemId_key";

-- AlterTable
ALTER TABLE "product_lines" DROP COLUMN "productId";

-- CreateIndex
CREATE UNIQUE INDEX "product_lines_variantId_itemId_key" ON "product_lines"("variantId", "itemId");

-- AddForeignKey
ALTER TABLE "product_lines" ADD CONSTRAINT "product_lines_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- sales: point at the variant that was sold (the Standard variant of the
-- product — the only one that exists at this point)
ALTER TABLE "sales" ADD COLUMN "productVariantId" INTEGER;
UPDATE "sales" s
SET "productVariantId" = pv."id"
FROM "product_variants" pv
WHERE pv."productId" = s."productId" AND pv."isActive" = true;
ALTER TABLE "sales" ALTER COLUMN "productVariantId" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_productVariantId_fkey" FOREIGN KEY ("productVariantId") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "description" TEXT,
ADD COLUMN     "handle" TEXT,
ADD COLUMN     "imageUrl" TEXT,
ADD COLUMN     "lastSyncedAt" TIMESTAMP(3),
ADD COLUMN     "productUrl" TEXT,
ADD COLUMN     "shopifyId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "products_shopifyId_key" ON "products"("shopifyId");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_shopifyVariantId_key" ON "product_variants"("shopifyVariantId");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_productId_title_key" ON "product_variants"("productId", "title");

-- CreateIndex
CREATE UNIQUE INDEX "seen_website_products_shopifyId_key" ON "seen_website_products"("shopifyId");
