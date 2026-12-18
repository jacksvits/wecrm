-- Реквизиты контрагента-организации и КПП собственной организации.
-- Только добавление nullable/default-колонок: совместимо с blue-green deploy.
ALTER TABLE "contacts" ADD COLUMN "kpp" TEXT;
ALTER TABLE "contacts" ADD COLUMN "account" TEXT;
ALTER TABLE "contacts" ADD COLUMN "bik" TEXT;
ALTER TABLE "contacts" ADD COLUMN "corrAccount" TEXT;
ALTER TABLE "contacts" ADD COLUMN "bankName" TEXT;

ALTER TABLE "organization_requisites" ADD COLUMN "kpp" TEXT NOT NULL DEFAULT '';
