-- «Авито сообщения»: собственные учётные данные приложения Авито и пользовательский токен OAuth
ALTER TABLE "public"."avito_messages_settings" ADD COLUMN "client_id" TEXT;
ALTER TABLE "public"."avito_messages_settings" ADD COLUMN "client_secret" TEXT;
ALTER TABLE "public"."avito_messages_settings" ADD COLUMN "user_access_token" TEXT;
ALTER TABLE "public"."avito_messages_settings" ADD COLUMN "user_refresh_token" TEXT;
ALTER TABLE "public"."avito_messages_settings" ADD COLUMN "user_token_expires_at" TIMESTAMP(3);
