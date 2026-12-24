-- Плагин «WordPress»: раздельные интервалы автосинхронизации заказов и товаров (0 — вручную)

ALTER TABLE "wordpress_settings" ADD COLUMN "order_sync_minutes" INTEGER NOT NULL DEFAULT 15;
ALTER TABLE "wordpress_settings" ADD COLUMN "product_sync_minutes" INTEGER NOT NULL DEFAULT 15;
