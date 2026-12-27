-- CreateTable
CREATE TABLE "product_name_templates" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_name_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_name_templates_sort_order_idx" ON "product_name_templates"("sort_order");

