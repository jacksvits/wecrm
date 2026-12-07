-- Авито: пользовательский токен (authorization_code) для Автозагрузки/чата
ALTER TABLE "public"."avito_settings" ADD COLUMN "user_access_token" TEXT;
ALTER TABLE "public"."avito_settings" ADD COLUMN "user_refresh_token" TEXT;
ALTER TABLE "public"."avito_settings" ADD COLUMN "user_token_expires_at" TIMESTAMP(3);
