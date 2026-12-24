-- Плагин «WordPress» (WooCommerce): синхронизация товаров, цен, остатков и заказов

-- AlterTable products: признак выгрузки и идентификатор товара в WooCommerce
ALTER TABLE "products" ADD COLUMN "sync_to_wordpress" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN "woo_product_id" INTEGER;
ALTER TABLE "products" ADD COLUMN "woo_synced_at" TIMESTAMP(3);

-- AlterTable price_types: вид цен для синхронизации с WooCommerce
ALTER TABLE "price_types" ADD COLUMN "for_wordpress" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable wordpress_settings
CREATE TABLE "wordpress_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "site_url" TEXT NOT NULL DEFAULT '',
    "consumer_key" TEXT NOT NULL DEFAULT '',
    "consumer_secret" TEXT NOT NULL DEFAULT '',
    "warehouse_id" TEXT,
    "pull_products" BOOLEAN NOT NULL DEFAULT true,
    "push_products" BOOLEAN NOT NULL DEFAULT true,
    "sync_price" BOOLEAN NOT NULL DEFAULT true,
    "sync_stock" BOOLEAN NOT NULL DEFAULT true,
    "import_orders" BOOLEAN NOT NULL DEFAULT true,
    "order_status_map" TEXT NOT NULL DEFAULT '{}',
    "description_template" TEXT NOT NULL DEFAULT '',
    "last_product_sync_at" TIMESTAMP(3),
    "last_order_sync_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wordpress_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable wordpress_products (связь товаров CRM с товарами WooCommerce)
CREATE TABLE "wordpress_products" (
    "id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "woo_product_id" INTEGER NOT NULL,
    "woo_sku" TEXT NOT NULL DEFAULT '',
    "woo_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "woo_stock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "last_sync_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wordpress_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable wordpress_orders (импортированные заказы WooCommerce)
CREATE TABLE "wordpress_orders" (
    "id" TEXT NOT NULL,
    "woo_order_id" INTEGER NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT '',
    "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'RUB',
    "customer" TEXT NOT NULL DEFAULT '{}',
    "items" TEXT NOT NULL DEFAULT '[]',
    "contact_id" TEXT,
    "deal_id" TEXT,
    "raw" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wordpress_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "products_woo_product_id_key" ON "products"("woo_product_id");
CREATE UNIQUE INDEX "wordpress_products_product_id_key" ON "wordpress_products"("product_id");
CREATE UNIQUE INDEX "wordpress_products_woo_product_id_key" ON "wordpress_products"("woo_product_id");
CREATE UNIQUE INDEX "wordpress_orders_woo_order_id_key" ON "wordpress_orders"("woo_order_id");
CREATE INDEX "wordpress_orders_contact_id_idx" ON "wordpress_orders"("contact_id");
CREATE INDEX "wordpress_orders_deal_id_idx" ON "wordpress_orders"("deal_id");

-- AddForeignKey
ALTER TABLE "wordpress_products" ADD CONSTRAINT "wordpress_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "wordpress_orders" ADD CONSTRAINT "wordpress_orders_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "wordpress_orders" ADD CONSTRAINT "wordpress_orders_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
