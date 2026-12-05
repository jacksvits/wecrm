-- Контур «Производство»: собственный каталог, склады и виды цен
ALTER TABLE "product_categories" ADD COLUMN "division" TEXT NOT NULL DEFAULT 'sale';
ALTER TABLE "warehouses" ADD COLUMN "division" TEXT NOT NULL DEFAULT 'sale';
ALTER TABLE "price_types" ADD COLUMN "division" TEXT NOT NULL DEFAULT 'sale';
