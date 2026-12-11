-- Списание склада CRM по заказам OZON (FBS): дедуп по номеру отправления.
-- write_off — списано при переходе отправления в доставку; restored — возвращено по отмене.
CREATE TABLE "ozon_posting_stock" (
    "id" TEXT NOT NULL,
    "posting_number" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ozon_posting_stock_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ozon_posting_stock_posting_number_key" ON "ozon_posting_stock"("posting_number");
