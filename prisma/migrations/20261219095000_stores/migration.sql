CREATE TYPE "store_kind" AS ENUM (
  'RESTAURANT',
  'CAFE',
  'BAKERY',
  'SWEETS',
  'FAST_FOOD',
  'VEGETABLES',
  'FRUIT',
  'GROCERY',
  'SUPERMARKET',
  'BUTCHER',
  'POULTRY',
  'FISH',
  'DAIRY',
  'NUTS',
  'SPICES',
  'CARS',
  'CAR_PARTS',
  'TIRES',
  'CAR_WASH',
  'MOTORCYCLE',
  'BICYCLES',
  'GAS_STATION',
  'PHARMACY',
  'CLINIC',
  'DENTAL',
  'VET',
  'PETS',
  'CLOTHING',
  'SHOES',
  'BAGS',
  'JEWELRY',
  'PERFUME',
  'OPTICS',
  'ELECTRONICS',
  'PHONES',
  'APPLIANCES',
  'FURNITURE',
  'HARDWARE',
  'BUILDING',
  'PAINT',
  'ELECTRIC',
  'PLUMBING',
  'HOUSEHOLD',
  'BOOKS',
  'STATIONERY',
  'TOYS',
  'SPORTS',
  'BABY',
  'GIFTS',
  'FLOWERS',
  'LAUNDRY',
  'BARBER',
  'BEAUTY',
  'PRINTING',
  'PHOTO',
  'WHOLESALE',
  'MALL',
  'OTHER'
);

CREATE TABLE "stores" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "name" VARCHAR(160) NOT NULL,
  "kind" "store_kind" NOT NULL,
  "address_line" VARCHAR(500) NOT NULL,
  "phone" VARCHAR(32),
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stores_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "stores_kind_idx" ON "stores"("kind");
CREATE INDEX "stores_name_idx" ON "stores"("name");

ALTER TABLE "stores"
  ADD CONSTRAINT "stores_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "permissions" ("id", "key", "description")
VALUES
  (gen_random_uuid(), 'stores.read', 'Read shops and stores'),
  (gen_random_uuid(), 'stores.manage', 'Create, update, and delete shops and stores')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" IN ('stores.read', 'stores.manage')
WHERE r."key" IN ('ADMIN', 'CONTROLLER')
ON CONFLICT DO NOTHING;
