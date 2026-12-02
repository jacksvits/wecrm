-- «Роль по умолчанию»: роль, назначаемая при самостоятельной регистрации (только одна роль)
ALTER TABLE "roles" ADD COLUMN "is_default" BOOLEAN NOT NULL DEFAULT false;
