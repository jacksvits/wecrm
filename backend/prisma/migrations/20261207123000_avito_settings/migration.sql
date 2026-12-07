-- CreateTable AvitoSettings + поля Product (sync_to_avito, avito_item_id) + флаг PriceType.for_avito
CREATE TABLE "public"."avito_settings" (
    "id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "client_secret" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "auto_sync" BOOLEAN NOT NULL DEFAULT true,
    "products_mode" TEXT NOT NULL DEFAULT 'to_avito',
    "prices_mode" TEXT NOT NULL DEFAULT 'to_avito',
    "stocks_mode" TEXT NOT NULL DEFAULT 'to_avito',
    "products_interval_minutes" INTEGER NOT NULL DEFAULT 60,
    "prices_interval_minutes" INTEGER NOT NULL DEFAULT 60,
    "stocks_interval_minutes" INTEGER NOT NULL DEFAULT 60,
    "last_sync_at" TIMESTAMP(3),
    "last_sync_result" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "avito_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "avito_settings_client_id_key" ON "public"."avito_settings"("client_id");

ALTER TABLE "public"."products" ADD COLUMN "sync_to_avito" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "public"."products" ADD COLUMN "avito_item_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "products_avito_item_id_key" ON "public"."products"("avito_item_id");

ALTER TABLE "public"."price_types" ADD COLUMN "for_avito" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "public"."avito_settings" ADD COLUMN "feed_token" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "avito_settings_feed_token_key" ON "public"."avito_settings"("feed_token");
