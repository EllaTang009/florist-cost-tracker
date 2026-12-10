-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('USD', 'CNY');

-- AlterEnum
ALTER TYPE "SupplierType" ADD VALUE 'ONLINE_STORE';

-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "defaultCurrency" "Currency",
ADD COLUMN     "platform" TEXT;

-- AlterTable
ALTER TABLE "purchase_orders" ADD COLUMN     "currency" "Currency" NOT NULL DEFAULT 'USD',
ADD COLUMN     "deliveryFeeBase" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "exchangeRateToBase" DECIMAL(12,6) NOT NULL DEFAULT 1,
ADD COLUMN     "otherFeeBase" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "subtotalBase" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "totalBase" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "purchase_lines" ADD COLUMN     "costPerBaseUnitBase" DECIMAL(12,4),
ADD COLUMN     "lineTotalBase" DECIMAL(12,2) NOT NULL DEFAULT 0;
