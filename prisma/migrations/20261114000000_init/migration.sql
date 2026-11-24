-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('ACTIVE', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "captain_availability" AS ENUM ('AVAILABLE', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('DRAFT', 'AVAILABLE', 'ASSIGNED', 'PICKING_UP', 'PICKED_UP', 'ON_THE_WAY', 'DELIVERED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "assignment_method" AS ENUM ('CLAIM', 'MANUAL');

-- CreateEnum
CREATE TYPE "commission_scope" AS ENUM ('COMPANY', 'CAPTAIN');

-- CreateEnum
CREATE TYPE "custody_movement_type" AS ENUM ('ISSUE', 'PURCHASE', 'RETURN', 'CARRY_FORWARD', 'REVERSAL');

-- CreateEnum
CREATE TYPE "day_close_status" AS ENUM ('OPEN', 'PARTIAL', 'CLOSED');

-- CreateEnum
CREATE TYPE "purchase_status" AS ENUM ('RECORDED', 'REVERSED');

-- CreateEnum
CREATE TYPE "collection_status" AS ENUM ('RECORDED', 'VERIFIED', 'REVERSED');

-- CreateEnum
CREATE TYPE "handover_kind" AS ENUM ('COLLECTION', 'CUSTODY_RETURN', 'EARNING_PAYOUT');

-- CreateEnum
CREATE TYPE "account_type" AS ENUM ('ASSET', 'LIABILITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "normal_balance" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "posting_kind" AS ENUM ('CUSTODY_ISSUE', 'ORDER_PURCHASE', 'CUSTOMER_COLLECTION', 'COLLECTION_HANDOVER', 'CUSTODY_RETURN', 'CAPTAIN_EARNING_PAYOUT', 'OPERATING_EXPENSE', 'ORDER_LOSS', 'SETTLEMENT_ADJUSTMENT', 'REVERSAL');

-- CreateEnum
CREATE TYPE "equipment_condition" AS ENUM ('GOOD', 'FAIR', 'DAMAGED', 'LOST', 'RETIRED');

-- CreateEnum
CREATE TYPE "equipment_event_kind" AS ENUM ('ASSIGNED', 'RETURNED', 'CONDITION_CHANGED', 'LOSS', 'DAMAGE', 'NOTE');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "username" VARCHAR(64) NOT NULL,
    "display_name" VARCHAR(160) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "phone" VARCHAR(32),
    "status" "user_status" NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" VARCHAR(32) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" VARCHAR(80) NOT NULL,
    "description" VARCHAR(240) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "platform" VARCHAR(32) NOT NULL,
    "last_seen_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "family_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "replaced_by_session_id" UUID,
    "user_agent" VARCHAR(240),
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "captain_profiles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "availability" "captain_availability" NOT NULL DEFAULT 'UNAVAILABLE',
    "max_active_orders" INTEGER NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "captain_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_settings" (
    "id" TEXT NOT NULL,
    "timezone" VARCHAR(64) NOT NULL,
    "business_day_start_minute" INTEGER NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "currency_scale" INTEGER NOT NULL,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "scope" "commission_scope" NOT NULL,
    "captain_id" UUID,
    "rate" DECIMAL(7,6) NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "note" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(32) NOT NULL,
    "status" "order_status" NOT NULL DEFAULT 'DRAFT',
    "customer_name" VARCHAR(160) NOT NULL,
    "customer_phone" VARCHAR(32) NOT NULL,
    "area_label" VARCHAR(160),
    "address_line" TEXT,
    "internal_notes" TEXT,
    "assigned_captain_id" UUID,
    "available_at" TIMESTAMPTZ(6),
    "current_snapshot_id" UUID,
    "cancel_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "cancelled_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_financial_snapshots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "items_subtotal" DECIMAL(18,0) NOT NULL,
    "delivery_fee" DECIMAL(18,0) NOT NULL,
    "customer_total" DECIMAL(18,0) NOT NULL,
    "commission_rate" DECIMAL(7,6) NOT NULL,
    "commission_amount" DECIMAL(18,0) NOT NULL,
    "captain_delivery_earning" DECIMAL(18,0) NOT NULL,
    "commission_rule_id" UUID NOT NULL,
    "reason" TEXT,
    "captured_by_id" UUID NOT NULL,
    "captured_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_financial_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "description" VARCHAR(240) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "line_amount" DECIMAL(18,0) NOT NULL,
    "sort_order" INTEGER NOT NULL,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "captain_id" UUID NOT NULL,
    "method" "assignment_method" NOT NULL,
    "idempotency_key" VARCHAR(128),
    "assigned_by_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_at" TIMESTAMPTZ(6),
    "released_by_id" UUID,
    "release_reason" TEXT,

    CONSTRAINT "order_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_status_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "from_status" "order_status",
    "to_status" "order_status" NOT NULL,
    "actor_id" UUID NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_custodies" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "captain_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "status" "day_close_status" NOT NULL DEFAULT 'OPEN',
    "opening_balance" DECIMAL(18,0) NOT NULL,
    "previous_custody_id" UUID,
    "opened_by_id" UUID NOT NULL,
    "closed_by_id" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_custodies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custody_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "custody_id" UUID NOT NULL,
    "type" "custody_movement_type" NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "order_id" UUID,
    "counter_custody_id" UUID,
    "reverses_movement_id" UUID,
    "journal_entry_id" UUID,
    "idempotency_key" VARCHAR(128),
    "note" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custody_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_purchases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "custody_movement_id" UUID,
    "amount" DECIMAL(18,0) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "status" "purchase_status" NOT NULL DEFAULT 'RECORDED',
    "idempotency_key" VARCHAR(128),
    "reverses_purchase_id" UUID,
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_collections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "status" "collection_status" NOT NULL DEFAULT 'RECORDED',
    "recorded_by_id" UUID NOT NULL,
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ(6),
    "journal_entry_id" UUID,
    "idempotency_key" VARCHAR(128),
    "reverses_collection_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_settlements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "captain_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "status" "day_close_status" NOT NULL DEFAULT 'OPEN',
    "note" TEXT,
    "created_by_id" UUID NOT NULL,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlement_adjustments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "settlement_id" UUID NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "journal_entry_id" UUID,
    "idempotency_key" VARCHAR(128),
    "reverses_adjustment_id" UUID,
    "created_by_id" UUID NOT NULL,
    "approved_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settlement_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_handovers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "captain_id" UUID NOT NULL,
    "settlement_id" UUID,
    "business_date" DATE NOT NULL,
    "kind" "handover_kind" NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "journal_entry_id" UUID,
    "idempotency_key" VARCHAR(128),
    "note" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_handovers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(8) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "account_type" "account_type" NOT NULL,
    "normal_balance" "normal_balance" NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "currency_code" VARCHAR(3) NOT NULL,
    "posting_kind" "posting_kind" NOT NULL,
    "source_type" VARCHAR(64) NOT NULL,
    "source_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "reverses_entry_id" UUID,
    "created_by_id" UUID NOT NULL,
    "posted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "entry_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "debit" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "currency_code" VARCHAR(3) NOT NULL,
    "captain_id" UUID,
    "order_id" UUID,
    "memo" TEXT,

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_expenses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "amount" DECIMAL(18,0) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "category" VARCHAR(64) NOT NULL,
    "description" TEXT NOT NULL,
    "incurred_on" DATE NOT NULL,
    "vendor_name" VARCHAR(160),
    "journal_entry_id" UUID,
    "idempotency_key" VARCHAR(128),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_types" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipment_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "type_id" UUID NOT NULL,
    "asset_code" VARCHAR(64) NOT NULL,
    "condition" "equipment_condition" NOT NULL DEFAULT 'GOOD',
    "notes" TEXT,
    "retired_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipment_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "item_id" UUID NOT NULL,
    "captain_id" UUID NOT NULL,
    "assigned_by_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "returned_at" TIMESTAMPTZ(6),
    "returned_by_id" UUID,
    "return_condition" "equipment_condition",
    "notes" TEXT,

    CONSTRAINT "equipment_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "item_id" UUID NOT NULL,
    "assignment_id" UUID,
    "kind" "equipment_event_kind" NOT NULL,
    "from_condition" "equipment_condition",
    "to_condition" "equipment_condition",
    "note" TEXT,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_id" UUID,
    "action" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(80) NOT NULL,
    "entity_id" UUID NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE INDEX "users_status_idx" ON "users"("status");

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_key" ON "roles"("key");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE INDEX "devices_user_id_idx" ON "devices"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_refresh_token_hash_key" ON "sessions"("refresh_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_replaced_by_session_id_key" ON "sessions"("replaced_by_session_id");

-- CreateIndex
CREATE INDEX "sessions_user_id_expires_at_idx" ON "sessions"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "sessions_family_id_idx" ON "sessions"("family_id");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_expires_at_idx" ON "password_reset_tokens"("user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "captain_profiles_user_id_key" ON "captain_profiles"("user_id");

-- CreateIndex
CREATE INDEX "commission_rules_scope_captain_id_priority_effective_from_idx" ON "commission_rules"("scope", "captain_id", "priority", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "orders_code_key" ON "orders"("code");

-- CreateIndex
CREATE UNIQUE INDEX "orders_current_snapshot_id_key" ON "orders"("current_snapshot_id");

-- CreateIndex
CREATE INDEX "orders_status_available_at_idx" ON "orders"("status", "available_at");

-- CreateIndex
CREATE INDEX "orders_assigned_captain_id_status_idx" ON "orders"("assigned_captain_id", "status");

-- CreateIndex
CREATE INDEX "orders_created_at_idx" ON "orders"("created_at");

-- CreateIndex
CREATE INDEX "order_financial_snapshots_commission_rule_id_idx" ON "order_financial_snapshots"("commission_rule_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_financial_snapshots_order_id_sequence_key" ON "order_financial_snapshots"("order_id", "sequence");

-- CreateIndex
CREATE INDEX "order_items_order_id_sort_order_idx" ON "order_items"("order_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "order_assignments_idempotency_key_key" ON "order_assignments"("idempotency_key");

-- CreateIndex
CREATE INDEX "order_assignments_captain_id_released_at_idx" ON "order_assignments"("captain_id", "released_at");

-- CreateIndex
CREATE INDEX "order_assignments_order_id_assigned_at_idx" ON "order_assignments"("order_id", "assigned_at");

-- CreateIndex
CREATE INDEX "order_status_changes_order_id_created_at_idx" ON "order_status_changes"("order_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "daily_custodies_previous_custody_id_key" ON "daily_custodies"("previous_custody_id");

-- CreateIndex
CREATE INDEX "daily_custodies_status_idx" ON "daily_custodies"("status");

-- CreateIndex
CREATE UNIQUE INDEX "daily_custodies_captain_id_business_date_key" ON "daily_custodies"("captain_id", "business_date");

-- CreateIndex
CREATE UNIQUE INDEX "custody_movements_reverses_movement_id_key" ON "custody_movements"("reverses_movement_id");

-- CreateIndex
CREATE UNIQUE INDEX "custody_movements_journal_entry_id_key" ON "custody_movements"("journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "custody_movements_idempotency_key_key" ON "custody_movements"("idempotency_key");

-- CreateIndex
CREATE INDEX "custody_movements_custody_id_created_at_idx" ON "custody_movements"("custody_id", "created_at");

-- CreateIndex
CREATE INDEX "custody_movements_order_id_idx" ON "custody_movements"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_purchases_custody_movement_id_key" ON "order_purchases"("custody_movement_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_purchases_idempotency_key_key" ON "order_purchases"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "order_purchases_reverses_purchase_id_key" ON "order_purchases"("reverses_purchase_id");

-- CreateIndex
CREATE INDEX "order_purchases_order_id_status_idx" ON "order_purchases"("order_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "customer_collections_journal_entry_id_key" ON "customer_collections"("journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_collections_idempotency_key_key" ON "customer_collections"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "customer_collections_reverses_collection_id_key" ON "customer_collections"("reverses_collection_id");

-- CreateIndex
CREATE INDEX "customer_collections_order_id_status_idx" ON "customer_collections"("order_id", "status");

-- CreateIndex
CREATE INDEX "daily_settlements_status_idx" ON "daily_settlements"("status");

-- CreateIndex
CREATE UNIQUE INDEX "daily_settlements_captain_id_business_date_key" ON "daily_settlements"("captain_id", "business_date");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_adjustments_journal_entry_id_key" ON "settlement_adjustments"("journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_adjustments_idempotency_key_key" ON "settlement_adjustments"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_adjustments_reverses_adjustment_id_key" ON "settlement_adjustments"("reverses_adjustment_id");

-- CreateIndex
CREATE INDEX "settlement_adjustments_settlement_id_idx" ON "settlement_adjustments"("settlement_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_handovers_journal_entry_id_key" ON "cash_handovers"("journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_handovers_idempotency_key_key" ON "cash_handovers"("idempotency_key");

-- CreateIndex
CREATE INDEX "cash_handovers_captain_id_business_date_idx" ON "cash_handovers"("captain_id", "business_date");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_code_key" ON "accounts"("code");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_reverses_entry_id_key" ON "journal_entries"("reverses_entry_id");

-- CreateIndex
CREATE INDEX "journal_entries_posted_at_idx" ON "journal_entries"("posted_at");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_source_type_source_id_posting_kind_key" ON "journal_entries"("source_type", "source_id", "posting_kind");

-- CreateIndex
CREATE INDEX "journal_lines_account_id_idx" ON "journal_lines"("account_id");

-- CreateIndex
CREATE INDEX "journal_lines_captain_id_idx" ON "journal_lines"("captain_id");

-- CreateIndex
CREATE INDEX "journal_lines_order_id_idx" ON "journal_lines"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "business_expenses_journal_entry_id_key" ON "business_expenses"("journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "business_expenses_idempotency_key_key" ON "business_expenses"("idempotency_key");

-- CreateIndex
CREATE INDEX "business_expenses_incurred_on_idx" ON "business_expenses"("incurred_on");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_types_code_key" ON "equipment_types"("code");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_items_asset_code_key" ON "equipment_items"("asset_code");

-- CreateIndex
CREATE INDEX "equipment_items_type_id_condition_idx" ON "equipment_items"("type_id", "condition");

-- CreateIndex
CREATE INDEX "equipment_assignments_captain_id_returned_at_idx" ON "equipment_assignments"("captain_id", "returned_at");

-- CreateIndex
CREATE INDEX "equipment_assignments_item_id_assigned_at_idx" ON "equipment_assignments"("item_id", "assigned_at");

-- CreateIndex
CREATE INDEX "equipment_events_item_id_created_at_idx" ON "equipment_events"("item_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_events_entity_type_entity_id_created_at_idx" ON "audit_events"("entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_events_actor_id_created_at_idx" ON "audit_events"("actor_id", "created_at");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_replaced_by_session_id_fkey" FOREIGN KEY ("replaced_by_session_id") REFERENCES "sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "captain_profiles" ADD CONSTRAINT "captain_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_settings" ADD CONSTRAINT "company_settings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "captain_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_assigned_captain_id_fkey" FOREIGN KEY ("assigned_captain_id") REFERENCES "captain_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_current_snapshot_id_fkey" FOREIGN KEY ("current_snapshot_id") REFERENCES "order_financial_snapshots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_financial_snapshots" ADD CONSTRAINT "order_financial_snapshots_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_financial_snapshots" ADD CONSTRAINT "order_financial_snapshots_commission_rule_id_fkey" FOREIGN KEY ("commission_rule_id") REFERENCES "commission_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_financial_snapshots" ADD CONSTRAINT "order_financial_snapshots_captured_by_id_fkey" FOREIGN KEY ("captured_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_assignments" ADD CONSTRAINT "order_assignments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_assignments" ADD CONSTRAINT "order_assignments_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "captain_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_assignments" ADD CONSTRAINT "order_assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_assignments" ADD CONSTRAINT "order_assignments_released_by_id_fkey" FOREIGN KEY ("released_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_changes" ADD CONSTRAINT "order_status_changes_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_changes" ADD CONSTRAINT "order_status_changes_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_custodies" ADD CONSTRAINT "daily_custodies_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "captain_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_custodies" ADD CONSTRAINT "daily_custodies_previous_custody_id_fkey" FOREIGN KEY ("previous_custody_id") REFERENCES "daily_custodies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_custodies" ADD CONSTRAINT "daily_custodies_opened_by_id_fkey" FOREIGN KEY ("opened_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_custodies" ADD CONSTRAINT "daily_custodies_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_movements" ADD CONSTRAINT "custody_movements_custody_id_fkey" FOREIGN KEY ("custody_id") REFERENCES "daily_custodies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_movements" ADD CONSTRAINT "custody_movements_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_movements" ADD CONSTRAINT "custody_movements_counter_custody_id_fkey" FOREIGN KEY ("counter_custody_id") REFERENCES "daily_custodies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_movements" ADD CONSTRAINT "custody_movements_reverses_movement_id_fkey" FOREIGN KEY ("reverses_movement_id") REFERENCES "custody_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_movements" ADD CONSTRAINT "custody_movements_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_movements" ADD CONSTRAINT "custody_movements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_purchases" ADD CONSTRAINT "order_purchases_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_purchases" ADD CONSTRAINT "order_purchases_custody_movement_id_fkey" FOREIGN KEY ("custody_movement_id") REFERENCES "custody_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_purchases" ADD CONSTRAINT "order_purchases_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_purchases" ADD CONSTRAINT "order_purchases_reverses_purchase_id_fkey" FOREIGN KEY ("reverses_purchase_id") REFERENCES "order_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_collections" ADD CONSTRAINT "customer_collections_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_collections" ADD CONSTRAINT "customer_collections_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_collections" ADD CONSTRAINT "customer_collections_verified_by_id_fkey" FOREIGN KEY ("verified_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_collections" ADD CONSTRAINT "customer_collections_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_collections" ADD CONSTRAINT "customer_collections_reverses_collection_id_fkey" FOREIGN KEY ("reverses_collection_id") REFERENCES "customer_collections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_settlements" ADD CONSTRAINT "daily_settlements_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "captain_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_settlements" ADD CONSTRAINT "daily_settlements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_settlements" ADD CONSTRAINT "daily_settlements_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_adjustments" ADD CONSTRAINT "settlement_adjustments_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "daily_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_adjustments" ADD CONSTRAINT "settlement_adjustments_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_adjustments" ADD CONSTRAINT "settlement_adjustments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_adjustments" ADD CONSTRAINT "settlement_adjustments_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_adjustments" ADD CONSTRAINT "settlement_adjustments_reverses_adjustment_id_fkey" FOREIGN KEY ("reverses_adjustment_id") REFERENCES "settlement_adjustments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_handovers" ADD CONSTRAINT "cash_handovers_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "captain_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_handovers" ADD CONSTRAINT "cash_handovers_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "daily_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_handovers" ADD CONSTRAINT "cash_handovers_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_handovers" ADD CONSTRAINT "cash_handovers_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_reverses_entry_id_fkey" FOREIGN KEY ("reverses_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "captain_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_expenses" ADD CONSTRAINT "business_expenses_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_expenses" ADD CONSTRAINT "business_expenses_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_items" ADD CONSTRAINT "equipment_items_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "equipment_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_assignments" ADD CONSTRAINT "equipment_assignments_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "equipment_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_assignments" ADD CONSTRAINT "equipment_assignments_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "captain_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_assignments" ADD CONSTRAINT "equipment_assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_assignments" ADD CONSTRAINT "equipment_assignments_returned_by_id_fkey" FOREIGN KEY ("returned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_events" ADD CONSTRAINT "equipment_events_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "equipment_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_events" ADD CONSTRAINT "equipment_events_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "equipment_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_events" ADD CONSTRAINT "equipment_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Constraints Prisma cannot express. Appended to the init migration.
-- Do not drop these objects in a later migration.

ALTER TABLE users
  ADD CONSTRAINT users_username_chk CHECK (
    username = lower(username)
    AND username ~ '^[a-z0-9][a-z0-9._-]{1,62}$'
    AND char_length(btrim(display_name)) > 0
    AND char_length(password_hash) > 0
  );

ALTER TABLE company_settings
  ADD CONSTRAINT company_settings_singleton_chk CHECK (
    id = 'default'
    AND currency_code = 'SYP'
    AND currency_scale = 0
    AND business_day_start_minute BETWEEN 0 AND 1439
    AND char_length(timezone) > 0
  );

ALTER TABLE captain_profiles
  ADD CONSTRAINT captain_profiles_limit_chk CHECK (max_active_orders >= 1);

ALTER TABLE commission_rules
  ADD CONSTRAINT commission_rules_shape_chk CHECK (
    rate >= 0
    AND rate <= 1
    AND (effective_to IS NULL OR effective_to >= effective_from)
    AND (
      (scope = 'COMPANY' AND captain_id IS NULL)
      OR (scope = 'CAPTAIN' AND captain_id IS NOT NULL)
    )
  );

ALTER TABLE order_financial_snapshots
  ADD CONSTRAINT order_financial_snapshots_arithmetic_chk CHECK (
    currency_code = 'SYP'
    AND items_subtotal >= 0
    AND delivery_fee >= 0
    AND commission_amount >= 0
    AND commission_amount <= delivery_fee
    AND customer_total = items_subtotal + delivery_fee
    AND captain_delivery_earning = delivery_fee - commission_amount
    AND commission_rate >= 0
    AND commission_rate <= 1
    AND sequence >= 1
  );

ALTER TABLE order_items
  ADD CONSTRAINT order_items_amount_chk CHECK (
    quantity >= 1
    AND line_amount >= 0
  );

ALTER TABLE daily_custodies
  ADD CONSTRAINT daily_custodies_amount_chk CHECK (
    currency_code = 'SYP'
    AND opening_balance >= 0
  );

ALTER TABLE custody_movements
  ADD CONSTRAINT custody_movements_shape_chk CHECK (
    currency_code = 'SYP'
    AND (
      (
        type = 'CARRY_FORWARD'
        AND amount >= 0
        AND journal_entry_id IS NULL
        AND counter_custody_id IS NOT NULL
        AND order_id IS NULL
        AND reverses_movement_id IS NULL
      )
      OR (
        type = 'PURCHASE'
        AND amount > 0
        AND journal_entry_id IS NOT NULL
        AND counter_custody_id IS NULL
        AND order_id IS NOT NULL
        AND reverses_movement_id IS NULL
      )
      OR (
        type = 'REVERSAL'
        AND amount > 0
        AND journal_entry_id IS NOT NULL
        AND counter_custody_id IS NULL
        AND reverses_movement_id IS NOT NULL
      )
      OR (
        type IN ('ISSUE', 'RETURN')
        AND amount > 0
        AND journal_entry_id IS NOT NULL
        AND counter_custody_id IS NULL
        AND order_id IS NULL
        AND reverses_movement_id IS NULL
      )
    )
  );

ALTER TABLE order_purchases
  ADD CONSTRAINT order_purchases_amount_chk CHECK (
    currency_code = 'SYP'
    AND (
      (amount = 0 AND custody_movement_id IS NULL)
      OR (amount > 0 AND custody_movement_id IS NOT NULL)
    )
  );

ALTER TABLE customer_collections
  ADD CONSTRAINT customer_collections_amount_chk CHECK (
    currency_code = 'SYP'
    AND amount >= 0
  );

ALTER TABLE daily_settlements
  ADD CONSTRAINT daily_settlements_currency_chk CHECK (currency_code = 'SYP');

ALTER TABLE settlement_adjustments
  ADD CONSTRAINT settlement_adjustments_amount_chk CHECK (
    currency_code = 'SYP'
    AND amount <> 0
  );

ALTER TABLE cash_handovers
  ADD CONSTRAINT cash_handovers_amount_chk CHECK (
    currency_code = 'SYP'
    AND amount > 0
  );

ALTER TABLE journal_entries
  ADD CONSTRAINT journal_entries_shape_chk CHECK (
    currency_code = 'SYP'
    AND (
      (posting_kind = 'REVERSAL' AND reverses_entry_id IS NOT NULL)
      OR (posting_kind <> 'REVERSAL' AND reverses_entry_id IS NULL)
    )
  );

ALTER TABLE journal_lines
  ADD CONSTRAINT journal_lines_amount_chk CHECK (
    currency_code = 'SYP'
    AND debit >= 0
    AND credit >= 0
    AND NOT (debit > 0 AND credit > 0)
    AND (debit > 0 OR credit > 0)
  );

ALTER TABLE business_expenses
  ADD CONSTRAINT business_expenses_amount_chk CHECK (
    currency_code = 'SYP'
    AND amount > 0
  );

ALTER TABLE equipment_assignments
  ADD CONSTRAINT equipment_assignments_return_chk CHECK (
    (
      returned_at IS NULL
      AND returned_by_id IS NULL
      AND return_condition IS NULL
    )
    OR (
      returned_at IS NOT NULL
      AND returned_by_id IS NOT NULL
      AND return_condition IS NOT NULL
    )
  );

CREATE UNIQUE INDEX order_assignments_one_current_idx
  ON order_assignments (order_id)
  WHERE released_at IS NULL;

CREATE UNIQUE INDEX order_purchases_one_recorded_idx
  ON order_purchases (order_id)
  WHERE status = 'RECORDED';

CREATE UNIQUE INDEX customer_collections_one_open_idx
  ON customer_collections (order_id)
  WHERE status <> 'REVERSED';

CREATE UNIQUE INDEX equipment_assignments_one_active_idx
  ON equipment_assignments (item_id)
  WHERE returned_at IS NULL;

CREATE UNIQUE INDEX sessions_one_active_per_device_idx
  ON sessions (device_id)
  WHERE revoked_at IS NULL;

CREATE UNIQUE INDEX password_reset_tokens_one_open_idx
  ON password_reset_tokens (user_id)
  WHERE used_at IS NULL AND revoked_at IS NULL;

CREATE OR REPLACE FUNCTION reject_row_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION '% records are immutable', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER order_financial_snapshots_immutable
  BEFORE UPDATE OR DELETE ON order_financial_snapshots
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER order_status_changes_immutable
  BEFORE UPDATE OR DELETE ON order_status_changes
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER custody_movements_immutable
  BEFORE UPDATE OR DELETE ON custody_movements
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER journal_entries_immutable
  BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER journal_lines_immutable
  BEFORE UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER equipment_events_immutable
  BEFORE UPDATE OR DELETE ON equipment_events
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER audit_events_immutable
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE OR REPLACE FUNCTION protect_assignment_history()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.order_id <> OLD.order_id
    OR NEW.captain_id <> OLD.captain_id
    OR NEW.method <> OLD.method
    OR NEW.assigned_at <> OLD.assigned_at
    OR NEW.assigned_by_id <> OLD.assigned_by_id
    OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
  THEN
    RAISE EXCEPTION 'assignment identity is immutable';
  END IF;

  IF OLD.released_at IS NOT NULL AND (
    NEW.released_at IS DISTINCT FROM OLD.released_at
    OR NEW.released_by_id IS DISTINCT FROM OLD.released_by_id
    OR NEW.release_reason IS DISTINCT FROM OLD.release_reason
  ) THEN
    RAISE EXCEPTION 'released assignment is immutable';
  END IF;

  IF OLD.released_at IS NULL AND NEW.released_at IS NOT NULL AND NEW.released_by_id IS NULL THEN
    RAISE EXCEPTION 'releasing an assignment requires an actor';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER order_assignments_protect_history
  BEFORE UPDATE ON order_assignments
  FOR EACH ROW EXECUTE FUNCTION protect_assignment_history();

CREATE OR REPLACE FUNCTION protect_collection_financial_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.amount <> OLD.amount
    OR NEW.currency_code <> OLD.currency_code
    OR NEW.order_id <> OLD.order_id
    OR NEW.journal_entry_id IS DISTINCT FROM OLD.journal_entry_id
    OR NEW.recorded_by_id <> OLD.recorded_by_id
    OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
    OR NEW.reverses_collection_id IS DISTINCT FROM OLD.reverses_collection_id
  THEN
    RAISE EXCEPTION 'collection financial fields are immutable';
  END IF;

  IF OLD.status = 'REVERSED' THEN
    RAISE EXCEPTION 'reversed collection is immutable';
  END IF;

  IF OLD.status = 'VERIFIED' AND NEW.status NOT IN ('VERIFIED', 'REVERSED') THEN
    RAISE EXCEPTION 'invalid collection status change';
  END IF;

  IF OLD.status = 'RECORDED' AND NEW.status NOT IN ('RECORDED', 'VERIFIED', 'REVERSED') THEN
    RAISE EXCEPTION 'invalid collection status change';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER customer_collections_protect_amounts
  BEFORE UPDATE ON customer_collections
  FOR EACH ROW EXECUTE FUNCTION protect_collection_financial_fields();

CREATE OR REPLACE FUNCTION assert_journal_entry_balanced()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  target_entry uuid;
  entry_currency text;
  debit_sum numeric;
  credit_sum numeric;
  bad_currency integer;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    target_entry := COALESCE(NEW.id, OLD.id);
  ELSE
    target_entry := COALESCE(NEW.entry_id, OLD.entry_id);
  END IF;

  SELECT currency_code INTO entry_currency
  FROM journal_entries
  WHERE id = target_entry;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
    INTO debit_sum, credit_sum
  FROM journal_lines
  WHERE journal_lines.entry_id = target_entry;

  IF debit_sum <> credit_sum OR debit_sum = 0 THEN
    RAISE EXCEPTION 'journal entry % is not balanced for currency %', target_entry, entry_currency;
  END IF;

  SELECT COUNT(*) INTO bad_currency
  FROM journal_lines
  WHERE journal_lines.entry_id = target_entry
    AND journal_lines.currency_code <> entry_currency;

  IF bad_currency > 0 THEN
    RAISE EXCEPTION 'journal entry % mixes currencies', target_entry;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER journal_entries_balanced
  AFTER INSERT ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_journal_entry_balanced();

CREATE CONSTRAINT TRIGGER journal_lines_balanced
  AFTER INSERT ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_journal_entry_balanced();

CREATE OR REPLACE FUNCTION assert_source_journal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  expected_source text := TG_ARGV[0];
  row_id uuid;
  entry_id uuid;
  row_currency text;
BEGIN
  row_id := NEW.id;

  IF TG_TABLE_NAME = 'custody_movements' THEN
    SELECT journal_entry_id, currency_code INTO entry_id, row_currency
    FROM custody_movements
    WHERE id = row_id;
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;
    IF entry_id IS NULL THEN
      RETURN NULL;
    END IF;
  ELSIF TG_TABLE_NAME = 'customer_collections' THEN
    SELECT journal_entry_id, currency_code INTO entry_id, row_currency
    FROM customer_collections
    WHERE id = row_id;
  ELSIF TG_TABLE_NAME = 'cash_handovers' THEN
    SELECT journal_entry_id, currency_code INTO entry_id, row_currency
    FROM cash_handovers
    WHERE id = row_id;
  ELSIF TG_TABLE_NAME = 'business_expenses' THEN
    SELECT journal_entry_id, currency_code INTO entry_id, row_currency
    FROM business_expenses
    WHERE id = row_id;
  ELSIF TG_TABLE_NAME = 'settlement_adjustments' THEN
    SELECT journal_entry_id, currency_code INTO entry_id, row_currency
    FROM settlement_adjustments
    WHERE id = row_id;
  ELSE
    RAISE EXCEPTION 'journal source check is not defined for %', TG_TABLE_NAME;
  END IF;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF entry_id IS NULL THEN
    RAISE EXCEPTION '% % requires a journal entry', TG_TABLE_NAME, row_id;
  END IF;

  PERFORM 1
  FROM journal_entries
  WHERE id = entry_id
    AND source_type = expected_source
    AND source_id = row_id
    AND currency_code = row_currency;

  IF NOT FOUND THEN
    RAISE EXCEPTION '% % journal link is inconsistent', TG_TABLE_NAME, row_id;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER custody_movements_journal_source
  AFTER INSERT ON custody_movements
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_source_journal('CUSTODY_MOVEMENT');

CREATE CONSTRAINT TRIGGER customer_collections_journal_source
  AFTER INSERT ON customer_collections
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_source_journal('CUSTOMER_COLLECTION');

CREATE CONSTRAINT TRIGGER cash_handovers_journal_source
  AFTER INSERT ON cash_handovers
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_source_journal('CASH_HANDOVER');

CREATE CONSTRAINT TRIGGER business_expenses_journal_source
  AFTER INSERT ON business_expenses
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_source_journal('BUSINESS_EXPENSE');

CREATE CONSTRAINT TRIGGER settlement_adjustments_journal_source
  AFTER INSERT ON settlement_adjustments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_source_journal('SETTLEMENT_ADJUSTMENT');

CREATE OR REPLACE FUNCTION assert_purchase_movement()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  purchase order_purchases%ROWTYPE;
  movement custody_movements%ROWTYPE;
BEGIN
  SELECT * INTO purchase FROM order_purchases WHERE id = NEW.id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF purchase.amount = 0 THEN
    IF purchase.custody_movement_id IS NOT NULL THEN
      RAISE EXCEPTION 'zero purchase % cannot move custody', purchase.id;
    END IF;
    RETURN NULL;
  END IF;

  SELECT * INTO movement
  FROM custody_movements
  WHERE id = purchase.custody_movement_id;

  IF NOT FOUND
    OR movement.order_id IS DISTINCT FROM purchase.order_id
    OR movement.amount <> purchase.amount
    OR movement.currency_code <> purchase.currency_code
    OR movement.type NOT IN ('PURCHASE', 'REVERSAL')
  THEN
    RAISE EXCEPTION 'purchase % does not match its custody movement', purchase.id;
  END IF;

  IF purchase.status = 'RECORDED' AND movement.type <> 'PURCHASE' THEN
    RAISE EXCEPTION 'recorded purchase % requires a purchase movement', purchase.id;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER order_purchases_match_movement
  AFTER INSERT OR UPDATE ON order_purchases
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_purchase_movement();

CREATE OR REPLACE FUNCTION assert_order_assignment_state(target_order uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  ord orders%ROWTYPE;
  open_count integer;
  open_captain uuid;
BEGIN
  SELECT * INTO ord FROM orders WHERE id = target_order;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF ord.current_snapshot_id IS NOT NULL THEN
    PERFORM 1
    FROM order_financial_snapshots
    WHERE id = ord.current_snapshot_id
      AND order_id = ord.id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'current snapshot does not belong to order %', ord.id;
    END IF;
  END IF;

  IF ord.status = 'DRAFT' AND ord.current_snapshot_id IS NOT NULL THEN
    RAISE EXCEPTION 'draft order % cannot have a financial snapshot', ord.id;
  END IF;

  IF ord.status NOT IN ('DRAFT', 'CANCELLED') AND ord.current_snapshot_id IS NULL THEN
    RAISE EXCEPTION 'order % requires a financial snapshot', ord.id;
  END IF;

  SELECT COUNT(*) INTO open_count
  FROM order_assignments
  WHERE order_id = ord.id
    AND released_at IS NULL;

  SELECT captain_id INTO open_captain
  FROM order_assignments
  WHERE order_id = ord.id
    AND released_at IS NULL
  LIMIT 1;

  IF ord.status IN ('DRAFT', 'AVAILABLE', 'CANCELLED') THEN
    IF open_count <> 0 OR ord.assigned_captain_id IS NOT NULL THEN
      RAISE EXCEPTION 'order % in % cannot keep a current assignee', ord.id, ord.status;
    END IF;
    RETURN;
  END IF;

  IF open_count <> 1 OR ord.assigned_captain_id IS DISTINCT FROM open_captain THEN
    RAISE EXCEPTION 'order % assignment does not match status %', ord.id, ord.status;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION assignment_state_trigger()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  target_order uuid;
BEGIN
  IF TG_TABLE_NAME = 'orders' THEN
    target_order := NEW.id;
    IF target_order IS NULL THEN
      target_order := OLD.id;
    END IF;
  ELSE
    target_order := NEW.order_id;
    IF target_order IS NULL THEN
      target_order := OLD.order_id;
    END IF;
  END IF;

  PERFORM assert_order_assignment_state(target_order);

  IF TG_TABLE_NAME = 'order_assignments' THEN
    IF TG_OP = 'UPDATE' AND OLD.order_id IS DISTINCT FROM NEW.order_id THEN
      PERFORM assert_order_assignment_state(OLD.order_id);
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER orders_assignment_state
  AFTER INSERT OR UPDATE ON orders
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assignment_state_trigger();

CREATE CONSTRAINT TRIGGER order_assignments_state
  AFTER INSERT OR UPDATE OR DELETE ON order_assignments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assignment_state_trigger();
