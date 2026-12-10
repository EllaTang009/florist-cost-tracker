-- DropIndex
DROP INDEX "receipt_files_purchaseOrderId_key";

-- AlterTable
ALTER TABLE "receipt_files" ADD COLUMN     "originalPath" TEXT;
