-- Авито: секретный токен публичного XML-фида Автозагрузки
ALTER TABLE "public"."avito_settings" ADD COLUMN "feed_token" TEXT;

CREATE UNIQUE INDEX "avito_settings_feed_token_key" ON "public"."avito_settings"("feed_token");
