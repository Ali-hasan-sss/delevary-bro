-- AlterEnum
ALTER TYPE "posting_kind" ADD VALUE 'COMMISSION_SETTLEMENT';

-- AlterTable
ALTER TABLE "orders"
ADD COLUMN "commission_settled_at" TIMESTAMPTZ(6),
ADD COLUMN "commission_settlement_id" UUID;

-- CreateTable
CREATE TABLE "commission_settlements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "captain_id" UUID NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "order_count" INTEGER NOT NULL,
    "journal_entry_id" UUID,
    "idempotency_key" VARCHAR(128),
    "settled_by_id" UUID NOT NULL,
    "settled_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commission_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "commission_settlements_journal_entry_id_key" ON "commission_settlements"("journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "commission_settlements_idempotency_key_key" ON "commission_settlements"("idempotency_key");

-- CreateIndex
CREATE INDEX "commission_settlements_captain_id_settled_at_idx" ON "commission_settlements"("captain_id", "settled_at");

-- CreateIndex
CREATE INDEX "orders_assigned_captain_id_status_commission_settled_at_idx" ON "orders"("assigned_captain_id", "status", "commission_settled_at");

-- AddForeignKey
ALTER TABLE "commission_settlements" ADD CONSTRAINT "commission_settlements_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "captain_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_settlements" ADD CONSTRAINT "commission_settlements_settled_by_id_fkey" FOREIGN KEY ("settled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_settlements" ADD CONSTRAINT "commission_settlements_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_commission_settlement_id_fkey" FOREIGN KEY ("commission_settlement_id") REFERENCES "commission_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
