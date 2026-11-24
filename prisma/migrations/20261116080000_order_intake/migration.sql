ALTER TABLE "orders" ALTER COLUMN "customer_name" DROP NOT NULL;

ALTER TABLE "orders" ADD COLUMN "customer_latitude" DECIMAL(8, 6);
ALTER TABLE "orders" ADD COLUMN "customer_longitude" DECIMAL(9, 6);
ALTER TABLE "orders" ADD COLUMN "receipt_content_type" VARCHAR(32);
ALTER TABLE "orders" ADD COLUMN "receipt_captured_at" TIMESTAMPTZ(6);

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_location_pair_chk" CHECK (
    (
      "customer_latitude" IS NULL
      AND "customer_longitude" IS NULL
    )
    OR (
      "customer_latitude" BETWEEN -90 AND 90
      AND "customer_longitude" BETWEEN -180 AND 180
    )
  );

ALTER TABLE "order_items" ALTER COLUMN "description" TYPE VARCHAR(500);
