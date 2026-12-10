-- AlterTable
ALTER TABLE "purchase_orders" ADD COLUMN     "rateDate" DATE,
ADD COLUMN     "rateSource" VARCHAR(16);

-- CreateTable
CREATE TABLE "exchange_rates" (
    "id" SERIAL NOT NULL,
    "currency" "Currency" NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "rate" DECIMAL(12,6) NOT NULL,
    "rateDate" DATE NOT NULL,
    "source" VARCHAR(16) NOT NULL DEFAULT 'auto',
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "exchange_rates_currency_month_key" ON "exchange_rates"("currency", "month");
