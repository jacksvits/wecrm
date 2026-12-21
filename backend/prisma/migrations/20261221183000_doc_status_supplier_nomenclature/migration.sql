-- Статусы складских документов + поставщик + сопоставления номенклатуры поставщика
ALTER TABLE stock_documents ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'accepted';
ALTER TABLE stock_documents ADD COLUMN IF NOT EXISTS supplier_org TEXT;

CREATE TABLE IF NOT EXISTS supplier_nomenclature (
    id TEXT NOT NULL,
    organization TEXT NOT NULL DEFAULT '',
    article TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    product_id TEXT NOT NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP(3) NOT NULL,
    CONSTRAINT supplier_nomenclature_pkey PRIMARY KEY (id),
    CONSTRAINT supplier_nomenclature_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS supplier_nomenclature_organization_article_key ON supplier_nomenclature(organization, article);
CREATE INDEX IF NOT EXISTS supplier_nomenclature_product_id_idx ON supplier_nomenclature(product_id);
