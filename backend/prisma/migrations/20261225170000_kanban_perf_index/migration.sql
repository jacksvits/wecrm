-- Индекс для быстрого расчёта непрочитанных и даты последнего комментария в канбане
-- (groupBy по taskId с фильтром createdAt). IF NOT EXISTS — безопасен для всех tenant-БД.
CREATE INDEX IF NOT EXISTS "comments_taskId_createdAt_idx" ON "comments"("taskId", "createdAt");
