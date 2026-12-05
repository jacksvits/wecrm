-- Аналоги: группы карточек с единым складским остатком
CREATE TABLE "product_analog_groups" (
    "id" TEXT NOT NULL,
    "stock_product_id" TEXT NOT NULL,

    CONSTRAINT "product_analog_groups_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "products" ADD COLUMN "analog_group_id" TEXT;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_analog_group_id_fkey" FOREIGN KEY ("analog_group_id") REFERENCES "product_analog_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;
