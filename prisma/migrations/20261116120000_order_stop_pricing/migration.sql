-- Platform delivery pricing: base fee + extra stops.
CREATE TYPE "order_kind" AS ENUM ('INTERNAL', 'EXTERNAL');

ALTER TABLE "company_settings"
  ADD COLUMN "order_base_fee" DECIMAL(18, 0) NOT NULL DEFAULT 0,
  ADD COLUMN "stop_fee" DECIMAL(18, 0) NOT NULL DEFAULT 0;

ALTER TABLE "orders"
  ADD COLUMN "kind" "order_kind" NOT NULL DEFAULT 'INTERNAL',
  ADD COLUMN "stop_count" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "external_base_fee" DECIMAL(18, 0);

ALTER TABLE "company_settings"
  ADD CONSTRAINT company_settings_order_base_fee_chk CHECK (
    order_base_fee >= 0 AND scale(order_base_fee) = 0
  );

ALTER TABLE "company_settings"
  ADD CONSTRAINT company_settings_stop_fee_chk CHECK (
    stop_fee >= 0 AND scale(stop_fee) = 0
  );

ALTER TABLE "orders"
  ADD CONSTRAINT orders_stop_count_chk CHECK (stop_count >= 1);

ALTER TABLE "orders"
  ADD CONSTRAINT orders_external_base_fee_chk CHECK (
    (
      kind = 'INTERNAL'
      AND external_base_fee IS NULL
    )
    OR (
      kind = 'EXTERNAL'
      AND external_base_fee IS NOT NULL
      AND external_base_fee >= 0
      AND scale(external_base_fee) = 0
    )
  );
