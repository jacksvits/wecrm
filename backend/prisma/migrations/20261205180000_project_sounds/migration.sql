-- Звуки уведомлений перенесены с пользователей на уровень проекта
ALTER TABLE "users" DROP COLUMN IF EXISTS "sound_message";
ALTER TABLE "users" DROP COLUMN IF EXISTS "sound_task";
ALTER TABLE "users" DROP COLUMN IF EXISTS "sound_call";

-- CreateTable
CREATE TABLE "sound_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "message_url" TEXT,
    "task_url" TEXT,
    "call_url" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sound_settings_pkey" PRIMARY KEY ("id")
);
