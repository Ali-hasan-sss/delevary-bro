CREATE TABLE "expo_push_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expo_push_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "expo_push_tokens_token_key" ON "expo_push_tokens"("token");
CREATE INDEX "expo_push_tokens_user_id_idx" ON "expo_push_tokens"("user_id");

ALTER TABLE "expo_push_tokens"
ADD CONSTRAINT "expo_push_tokens_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "captain_purchase_notices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "captain_id" UUID NOT NULL,
    "seen_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "captain_purchase_notices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "captain_purchase_notices_order_id_captain_id_key"
ON "captain_purchase_notices"("order_id", "captain_id");
CREATE INDEX "captain_purchase_notices_captain_id_seen_at_idx"
ON "captain_purchase_notices"("captain_id", "seen_at");

ALTER TABLE "captain_purchase_notices"
ADD CONSTRAINT "captain_purchase_notices_order_id_fkey"
FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "captain_purchase_notices"
ADD CONSTRAINT "captain_purchase_notices_captain_id_fkey"
FOREIGN KEY ("captain_id") REFERENCES "captain_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
