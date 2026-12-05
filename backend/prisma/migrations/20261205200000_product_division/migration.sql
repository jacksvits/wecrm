-- Контур складского учёта: реализация (sale) / производство (production)
ALTER TABLE "products" ADD COLUMN "division" TEXT NOT NULL DEFAULT 'sale';

-- CreateIndex
CREATE INDEX "products_division_idx" ON "products"("division");
