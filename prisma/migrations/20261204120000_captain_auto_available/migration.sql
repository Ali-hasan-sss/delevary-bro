-- Captains start available. self_unavailable stays true only after they
-- switch themselves off, or an admin sets them unavailable.
ALTER TABLE "captain_profiles"
  ADD COLUMN "self_unavailable" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "captain_profiles"
  ALTER COLUMN "availability" SET DEFAULT 'AVAILABLE';
