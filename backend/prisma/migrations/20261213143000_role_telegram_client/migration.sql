ALTER TABLE "roles" ADD COLUMN IF NOT EXISTS "can_access_telegram_client" BOOLEAN NOT NULL DEFAULT true;
