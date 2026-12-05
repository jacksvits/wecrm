-- «Собственное производство»: товары реализации, видимые также в контуре «Производство»
ALTER TABLE "products" ADD COLUMN "own_production" BOOLEAN NOT NULL DEFAULT false;
