CREATE TABLE IF NOT EXISTS "vitrine_promo_settings" (
  "id" TEXT PRIMARY KEY,
  "slider_style" TEXT NOT NULL DEFAULT 'gloss',
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
