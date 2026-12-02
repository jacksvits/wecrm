-- Пометка пересланных сообщений: автор оригинала
ALTER TABLE "chat_messages" ADD COLUMN "forwarded_from_name" TEXT;
