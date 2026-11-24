-- Allow company equipment to be held by any staff member (captain or controller).
ALTER TABLE "equipment_assignments"
  ADD COLUMN "holder_user_id" UUID;

UPDATE "equipment_assignments" AS ea
SET "holder_user_id" = cp."user_id"
FROM "captain_profiles" AS cp
WHERE ea."captain_id" = cp."id"
  AND ea."holder_user_id" IS NULL;

ALTER TABLE "equipment_assignments"
  ALTER COLUMN "holder_user_id" SET NOT NULL;

ALTER TABLE "equipment_assignments"
  ALTER COLUMN "captain_id" DROP NOT NULL;

ALTER TABLE "equipment_assignments"
  ADD CONSTRAINT "equipment_assignments_holder_user_id_fkey"
  FOREIGN KEY ("holder_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "equipment_assignments_holder_user_id_returned_at_idx"
  ON "equipment_assignments"("holder_user_id", "returned_at");
