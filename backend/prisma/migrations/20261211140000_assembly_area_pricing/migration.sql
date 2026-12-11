-- Разборка: расчёт закупочной цены получаемых позиций по площади + дополнительные расходы.
ALTER TABLE "assembly_operations" ADD COLUMN "pricing_mode" TEXT NOT NULL DEFAULT 'quantity';
ALTER TABLE "assembly_operations" ADD COLUMN "expenses" JSONB NOT NULL DEFAULT '[]';

-- Справочник названий дополнительных расходов (выбор при повторных операциях).
CREATE TABLE "assembly_expense_types" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assembly_expense_types_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "assembly_expense_types_name_key" ON "assembly_expense_types"("name");
