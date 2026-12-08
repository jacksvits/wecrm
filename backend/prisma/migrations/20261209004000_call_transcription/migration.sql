-- Расшифровки звонков (локальный Whisper, ничего в облако не уходит)
CREATE TABLE "call_transcriptions" (
    "id" TEXT NOT NULL,
    "call_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "highlights" JSONB,
    "model" TEXT NOT NULL DEFAULT 'faster-whisper-small',
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "call_transcriptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "call_transcriptions_call_id_key" ON "call_transcriptions"("call_id");

ALTER TABLE "call_transcriptions" ADD CONSTRAINT "call_transcriptions_call_id_fkey" FOREIGN KEY ("call_id") REFERENCES "calls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
