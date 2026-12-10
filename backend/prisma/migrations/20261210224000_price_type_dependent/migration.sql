-- PriceType: зависимые виды цен (тип расчёта, базовый вид цен, наценка, округление)
ALTER TABLE "price_types" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'fixed';
ALTER TABLE "price_types" ADD COLUMN "base_price_type_id" TEXT;
ALTER TABLE "price_types" ADD COLUMN "markup_percent" NUMERIC(10,2);
ALTER TABLE "price_types" ADD COLUMN "round_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "price_types" ADD COLUMN "round_to" NUMERIC(12,2) NOT NULL DEFAULT 100;
