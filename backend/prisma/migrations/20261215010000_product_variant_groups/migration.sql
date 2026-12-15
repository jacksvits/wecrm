-- CreateTable
CREATE TABLE "variant_groups" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "key_field" TEXT NOT NULL,
    "main_product_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "variant_groups_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "products" ADD COLUMN "variant_group_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "variant_groups_main_product_id_key" ON "variant_groups"("main_product_id");

-- CreateIndex
CREATE INDEX "products_variant_group_id_idx" ON "products"("variant_group_id");

-- AddForeignKey
ALTER TABLE "variant_groups" ADD CONSTRAINT "variant_groups_main_product_id_fkey" FOREIGN KEY ("main_product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_variant_group_id_fkey" FOREIGN KEY ("variant_group_id") REFERENCES "variant_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;
