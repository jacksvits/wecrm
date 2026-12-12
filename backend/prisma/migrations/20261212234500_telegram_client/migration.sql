-- Встроенный клиент Telegram (MTProto): app-ключи и per-user сессии
CREATE TABLE "telegram_client_settings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "api_id" INTEGER NOT NULL,
    "api_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "telegram_client_sessions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "session_string" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "first_name" TEXT NOT NULL DEFAULT '',
    "last_name" TEXT NOT NULL DEFAULT '',
    "username" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "telegram_client_sessions_user_id_key" ON "telegram_client_sessions"("user_id");
