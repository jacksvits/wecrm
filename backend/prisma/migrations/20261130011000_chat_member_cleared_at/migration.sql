-- Очистка чата «у себя»: chat_members.cleared_at
ALTER TABLE "chat_members" ADD COLUMN "cleared_at" TIMESTAMP(3);
