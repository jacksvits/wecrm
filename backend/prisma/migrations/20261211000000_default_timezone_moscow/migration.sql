-- Дефолтный часовой пояс Europe/Moscow (+3) для всех тенантов и пользователей.
-- Ранее дефолт был UTC, из-за этого время в календаре отставало на 3 часа от Москвы.
ALTER TABLE "branding" ALTER COLUMN "timezone" SET DEFAULT 'Europe/Moscow';
UPDATE "branding" SET "timezone" = 'Europe/Moscow';
UPDATE "users" SET "timezone" = 'Europe/Moscow';
