-- Складские документы: оприходование / списание (заголовок + строки)
CREATE TABLE "stock_documents" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "warehouse_id" TEXT NOT NULL,
    "comment" TEXT,
    "user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_documents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stock_document_lines" (
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "price" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_document_lines_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "stock_documents_warehouse_id_idx" ON "stock_documents"("warehouse_id");
CREATE INDEX "stock_documents_date_idx" ON "stock_documents"("date");
CREATE INDEX "stock_document_lines_document_id_idx" ON "stock_document_lines"("document_id");
CREATE INDEX "stock_document_lines_product_id_idx" ON "stock_document_lines"("product_id");

ALTER TABLE "stock_documents" ADD CONSTRAINT "stock_documents_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_document_lines" ADD CONSTRAINT "stock_document_lines_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "stock_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_document_lines" ADD CONSTRAINT "stock_document_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
