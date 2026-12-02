-- Служебные сообщения о звонках 1-на-1 в личной переписке
ALTER TABLE "chat_messages" ADD COLUMN "kind" TEXT;
ALTER TABLE "chat_messages" ADD COLUMN "call_type" TEXT;
ALTER TABLE "chat_messages" ADD COLUMN "call_status" TEXT;
ALTER TABLE "chat_messages" ADD COLUMN "call_duration_sec" INTEGER DEFAULT 0;
