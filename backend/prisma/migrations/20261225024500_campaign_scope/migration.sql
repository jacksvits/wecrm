ALTER TABLE "discount_campaigns" ADD COLUMN IF NOT EXISTS "category_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
