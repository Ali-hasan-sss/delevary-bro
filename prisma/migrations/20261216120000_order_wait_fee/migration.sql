ALTER TABLE "company_settings"
  ADD COLUMN "wait_block_fee" DECIMAL(18, 0) NOT NULL DEFAULT 10;

ALTER TABLE "orders"
  ADD COLUMN "wait_minutes" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "order_financial_snapshots"
  ADD COLUMN "wait_fee" DECIMAL(18, 0) NOT NULL DEFAULT 0;
