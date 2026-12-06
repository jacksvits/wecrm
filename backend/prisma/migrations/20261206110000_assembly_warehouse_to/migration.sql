-- Сборка/разборка: отдельный склад выпуска (куда оприходуется результат)
ALTER TABLE "assembly_operations" ADD COLUMN "warehouse_to_id" TEXT NOT NULL DEFAULT '';
ALTER TABLE "assembly_operations" ADD COLUMN "warehouse_to_name" TEXT NOT NULL DEFAULT '';
