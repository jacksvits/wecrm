CREATE TABLE IF NOT EXISTS "discount_campaigns" (
  "id" TEXT PRIMARY KEY,
  "title" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'products',
  "value_type" TEXT NOT NULL DEFAULT 'percent',
  "value" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "promo_code" TEXT,
  "product_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "category_id" TEXT,
  "min_order_sum" DOUBLE PRECISION,
  "limit_uses" INTEGER,
  "used_count" INTEGER NOT NULL DEFAULT 0,
  "cashback_percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "start_at" TIMESTAMP(3),
  "end_at" TIMESTAMP(3),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "description" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "contact_wallets" (
  "id" TEXT PRIMARY KEY,
  "contact_id" TEXT NOT NULL UNIQUE,
  "balance" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "wallet_transactions" (
  "id" TEXT PRIMARY KEY,
  "contact_id" TEXT NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL,
  "reason" TEXT NOT NULL,
  "campaign_id" TEXT,
  "sale_id" TEXT,
  "comment" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "wallet_transactions_contact_id_idx" ON "wallet_transactions" ("contact_id");

ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "discount_sum" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "points_spent" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "points_earned" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "promo_code" TEXT;
