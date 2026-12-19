-- Конструктор этикеток/ценников: шаблоны с макетом из блоков.
-- Только CREATE TABLE: совместимо с blue-green deploy (expand-contract).
CREATE TABLE "label_templates" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "width_mm" DOUBLE PRECISION NOT NULL DEFAULT 58,
    "height_mm" DOUBLE PRECISION NOT NULL DEFAULT 40,
    "gap_mm" DOUBLE PRECISION NOT NULL DEFAULT 2,
    "layout" JSONB NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL
);
