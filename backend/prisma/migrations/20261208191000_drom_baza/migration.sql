-- CreateTable
CREATE TABLE "drom_baza_settings" (
    "id" TEXT NOT NULL,
    "packet_id" TEXT NOT NULL DEFAULT '',
    "api_key" TEXT NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "auto_sync" BOOLEAN NOT NULL DEFAULT true,
    "price_view" TEXT NOT NULL DEFAULT 'base',
    "last_sync_at" TIMESTAMP(3),
    "last_sync_result" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "drom_baza_settings_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "products" ADD COLUMN "sync_to_drom_baza" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "price_types" ADD COLUMN "for_drom" BOOLEAN NOT NULL DEFAULT false;
