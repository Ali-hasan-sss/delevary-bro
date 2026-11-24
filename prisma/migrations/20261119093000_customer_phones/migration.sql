-- Multiple phones per customer; each phone number stays globally unique.

CREATE TABLE "customer_phones" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "customer_id" UUID NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "label" VARCHAR(80),
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_phones_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customer_phones_phone_key" ON "customer_phones"("phone");
CREATE INDEX "customer_phones_customer_id_is_primary_idx" ON "customer_phones"("customer_id", "is_primary");

ALTER TABLE "customer_phones" ADD CONSTRAINT "customer_phones_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "customer_phones" ("customer_id", "phone", "is_primary")
SELECT "id", "phone", true FROM "customers";

DROP INDEX IF EXISTS "customers_phone_key";
ALTER TABLE "customers" DROP COLUMN "phone";
