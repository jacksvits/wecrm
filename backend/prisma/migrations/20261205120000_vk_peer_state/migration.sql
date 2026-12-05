-- CreateTable
CREATE TABLE "vk_peer_state" (
    "id" TEXT NOT NULL,
    "group_id" INTEGER NOT NULL,
    "peer_id" BIGINT NOT NULL,
    "last_message_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vk_peer_state_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vk_peer_state_group_id_peer_id_key" ON "vk_peer_state"("group_id", "peer_id");
