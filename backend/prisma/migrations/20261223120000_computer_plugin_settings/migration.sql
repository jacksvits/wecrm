-- CreateTable
CREATE TABLE "computer_plugin_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "computer_plugin_settings_pkey" PRIMARY KEY ("id")
);
