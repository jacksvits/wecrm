-- Настройки отправки сообщения по Enter в чате для мобильной и десктопной версии
ALTER TABLE "users" ADD COLUMN "chat_enter_send_mobile" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "chat_enter_send_desktop" BOOLEAN NOT NULL DEFAULT true;
