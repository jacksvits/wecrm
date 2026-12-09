-- Авито Автозагрузка: обязательные <Category> и <Address> в XML-фиде v3
ALTER TABLE "public"."avito_settings" ADD COLUMN "feed_category" TEXT;
ALTER TABLE "public"."avito_settings" ADD COLUMN "feed_city" TEXT;
