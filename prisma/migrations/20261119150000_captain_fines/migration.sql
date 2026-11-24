-- CreateTable
CREATE TABLE "captain_fines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "captain_id" UUID NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settled_at" TIMESTAMPTZ(6),
    "commission_settlement_id" UUID,

    CONSTRAINT "captain_fines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "captain_fines_captain_id_settled_at_idx" ON "captain_fines"("captain_id", "settled_at");

-- CreateIndex
CREATE INDEX "captain_fines_captain_id_created_at_idx" ON "captain_fines"("captain_id", "created_at");

-- CreateIndex
CREATE INDEX "captain_fines_commission_settlement_id_idx" ON "captain_fines"("commission_settlement_id");

-- AddForeignKey
ALTER TABLE "captain_fines" ADD CONSTRAINT "captain_fines_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "captain_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "captain_fines" ADD CONSTRAINT "captain_fines_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "captain_fines" ADD CONSTRAINT "captain_fines_commission_settlement_id_fkey" FOREIGN KEY ("commission_settlement_id") REFERENCES "commission_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
