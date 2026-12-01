-- Видеоконференции групповых чатов (mesh WebRTC) + участники
CREATE TABLE "call_conferences" (
    "id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "host_id" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'video',
    "status" TEXT NOT NULL DEFAULT 'ringing',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),

    CONSTRAINT "call_conferences_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "call_conference_participants" (
    "id" TEXT NOT NULL,
    "conference_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'invited',
    "joined_at" TIMESTAMP(3),
    "left_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "call_conference_participants_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "call_conferences_chat_id_created_at_idx" ON "call_conferences"("chat_id", "created_at");
CREATE INDEX "call_conference_participants_user_id_idx" ON "call_conference_participants"("user_id");
CREATE UNIQUE INDEX "call_conference_participants_conference_id_user_id_key" ON "call_conference_participants"("conference_id", "user_id");

ALTER TABLE "call_conferences" ADD CONSTRAINT "call_conferences_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "call_conferences" ADD CONSTRAINT "call_conferences_host_id_fkey" FOREIGN KEY ("host_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "call_conference_participants" ADD CONSTRAINT "call_conference_participants_conference_id_fkey" FOREIGN KEY ("conference_id") REFERENCES "call_conferences"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "call_conference_participants" ADD CONSTRAINT "call_conference_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
