ALTER TABLE "captain_profiles"
  ADD COLUMN "location_latitude" DECIMAL(9,6),
  ADD COLUMN "location_longitude" DECIMAL(9,6),
  ADD COLUMN "location_at" TIMESTAMPTZ(6);
