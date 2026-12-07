-- Авито сообщения: задачи из переписки, привязка сообщений, настройки плагина
ALTER TABLE "public"."tasks" ADD COLUMN "avito_chat_id" TEXT;
ALTER TABLE "public"."tasks" ADD COLUMN "avito_user_id" TEXT;
ALTER TABLE "public"."tasks" ADD COLUMN "avito_user_name" TEXT;
ALTER TABLE "public"."comments" ADD COLUMN "avito_message_id" TEXT;
CREATE UNIQUE INDEX "comments_avito_message_id_key" ON "public"."comments"("avito_message_id");

CREATE TABLE "public"."avito_messages_settings" (
    "id" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "default_assignee_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "avito_messages_settings_pkey" PRIMARY KEY ("id")
);
