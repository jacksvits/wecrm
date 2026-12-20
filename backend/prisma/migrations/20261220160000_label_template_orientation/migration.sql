-- Ориентация листа для печати шаблона этикетки.
-- Только добавление колонки с DEFAULT: совместимо с blue-green deploy.
ALTER TABLE "label_templates" ADD COLUMN "orientation" TEXT NOT NULL DEFAULT 'auto';
