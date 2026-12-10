-- Комментарии к новостям платформы от пользователей tenant'ов.
-- authorId nullable (пользователь tenant'а отсутствует в платформенной БД),
-- автор фиксируется строкой authorName. Expand-only: старые строки не трогаем.
ALTER TABLE "news_comments" ALTER COLUMN "author_id" DROP NOT NULL;
ALTER TABLE "news_comments" ADD COLUMN "author_name" TEXT NOT NULL DEFAULT '';
