-- Плагин «Яндекс Маркет»: настройки подключения (OAuth-токен, кампания), режимы и
-- расписание синхронизации цен/остатков, импорт заказов (заказ — задача).
ALTER TABLE "public"."tasks" ADD COLUMN "yandex_market_order_id" TEXT;
ALTER TABLE "public"."tasks" ADD COLUMN "yandex_market_order_status" TEXT;
ALTER TABLE "public"."products" ADD COLUMN "sync_to_yandex_market" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "public"."products" ADD COLUMN "yandex_market_offer_id" TEXT;
ALTER TABLE "public"."products" ADD COLUMN "yandex_market_synced_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "tasks_yandex_market_order_id_key" ON "public"."tasks"("yandex_market_order_id");
CREATE UNIQUE INDEX "products_yandex_market_offer_id_key" ON "public"."products"("yandex_market_offer_id");

CREATE TABLE "public"."yandex_market_settings" (
    "id" TEXT NOT NULL,
    "access_token" TEXT NOT NULL,
    "campaign_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "auto_sync" BOOLEAN NOT NULL DEFAULT true,
    "prices_mode" TEXT NOT NULL DEFAULT 'to_ym',
    "stocks_mode" TEXT NOT NULL DEFAULT 'to_ym',
    "prices_interval_minutes" INTEGER NOT NULL DEFAULT 60,
    "stocks_interval_minutes" INTEGER NOT NULL DEFAULT 60,
    "orders_interval_minutes" INTEGER NOT NULL DEFAULT 15,
    "import_orders" BOOLEAN NOT NULL DEFAULT true,
    "default_assignee_id" TEXT,
    "last_sync_at" TIMESTAMP(3),
    "last_sync_result" TEXT,
    "last_orders_sync_at" TIMESTAMP(3),
    "last_orders_sync_result" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "yandex_market_settings_pkey" PRIMARY KEY ("id")
);
