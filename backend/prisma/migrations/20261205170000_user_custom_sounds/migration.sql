-- Персональные звуки уведомлений (null = стандартный)
ALTER TABLE "users" ADD COLUMN "sound_message" TEXT;
ALTER TABLE "users" ADD COLUMN "sound_task" TEXT;
ALTER TABLE "users" ADD COLUMN "sound_call" TEXT;
