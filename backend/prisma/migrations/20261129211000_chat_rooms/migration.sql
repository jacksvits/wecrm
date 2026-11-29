-- Чаты: личные, групповые, поддержка; прочтения, mute, опросы, упоминания, редактирование

-- CreateTable chats
CREATE TABLE "chats" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'direct',
    "title" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" TEXT,
    "pinned_message_id" TEXT,

    CONSTRAINT "chats_pkey" PRIMARY KEY ("id")
);

-- CreateTable chat_members
CREATE TABLE "chat_members" (
    "id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "last_read_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "muted_until" TIMESTAMP(3),
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable chat_polls
CREATE TABLE "chat_polls" (
    "id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "multiple" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_polls_pkey" PRIMARY KEY ("id")
);

-- CreateTable chat_poll_options
CREATE TABLE "chat_poll_options" (
    "id" TEXT NOT NULL,
    "poll_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,

    CONSTRAINT "chat_poll_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable chat_poll_votes
CREATE TABLE "chat_poll_votes" (
    "id" TEXT NOT NULL,
    "option_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "chat_poll_votes_pkey" PRIMARY KEY ("id")
);

-- AlterTable chat_messages: chat_id, edited_at, mentions
ALTER TABLE "chat_messages" ADD COLUMN "chat_id" TEXT,
ADD COLUMN "edited_at" TIMESTAMP(3),
ADD COLUMN "mentions" TEXT[] NOT NULL DEFAULT '{}';

-- Бэкфилл: один общий чат на организацию, все существующие сообщения переходят в него
INSERT INTO "chats" ("id", "type", "title", "created_at")
VALUES ('global-chat', 'global', 'Общий чат', CURRENT_TIMESTAMP);

UPDATE "chat_messages" SET "chat_id" = 'global-chat' WHERE "chat_id" IS NULL;

-- Участники общего чата — все пользователи; last_read_at = сейчас, чтобы не было волны «непрочитанных»
INSERT INTO "chat_members" ("id", "chat_id", "user_id", "last_read_at", "joined_at")
SELECT 'cm-' || "id", 'global-chat', "id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM "users";

-- CreateIndex
CREATE INDEX "chats_type_idx" ON "chats"("type");
CREATE INDEX "chat_members_user_id_idx" ON "chat_members"("user_id");
CREATE INDEX "chat_messages_chat_id_created_at_idx" ON "chat_messages"("chat_id", "created_at");

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chat_members" ADD CONSTRAINT "chat_members_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chat_members" ADD CONSTRAINT "chat_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chat_polls" ADD CONSTRAINT "chat_polls_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "chat_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chat_poll_options" ADD CONSTRAINT "chat_poll_options_poll_id_fkey" FOREIGN KEY ("poll_id") REFERENCES "chat_polls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chat_poll_votes" ADD CONSTRAINT "chat_poll_votes_option_id_fkey" FOREIGN KEY ("option_id") REFERENCES "chat_poll_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Unique constraints
CREATE UNIQUE INDEX "chats_pinned_message_id_key" ON "chats"("pinned_message_id");
CREATE UNIQUE INDEX "chat_members_chat_id_user_id_key" ON "chat_members"("chat_id", "user_id");
CREATE UNIQUE INDEX "chat_polls_message_id_key" ON "chat_polls"("message_id");
CREATE UNIQUE INDEX "chat_poll_votes_option_id_user_id_key" ON "chat_poll_votes"("option_id", "user_id");
