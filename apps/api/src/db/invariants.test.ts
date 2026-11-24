import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  BASE_COMMISSION_RULE,
  BUSINESS_DAY,
  CHART_OF_ACCOUNTS,
  COMPANY_SETTINGS_ID,
  CURRENCY,
  CUSTODY_MOVEMENT_TYPES,
  JOURNAL_SOURCE,
  ORDER_STATUSES,
  PERMISSIONS,
  POSTING_KINDS,
  ROLE_GRANTS,
  ROLE_KEYS,
  STARTER_EQUIPMENT_TYPES,
  SYSTEM_USER_ID,
} from "@delivery/shared";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

for (const candidate of [
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env"),
]) {
  if (!process.env.DATABASE_URL && existsSync(candidate)) {
    process.loadEnvFile(candidate);
  }
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required for schema invariant tests");
}

const pool = new pg.Pool({ connectionString: databaseUrl, max: 4 });
const CONSTRAINT_CODES = new Set(["23514", "23505", "P0001"]);

afterAll(async () => {
  await pool.end();
});

describe("seeded reference data", () => {
  it("loads the permission catalog and the default role grants", async () => {
    const permissions = await pool.query<{ key: string }>(
      "SELECT key FROM permissions ORDER BY key",
    );
    expect(permissions.rows.map((row) => row.key)).toEqual(
      [...PERMISSIONS.map((permission) => permission.key)].sort(),
    );

    for (const role of ROLE_KEYS) {
      const grants = await pool.query<{ key: string }>(
        `SELECT p.key
         FROM role_permissions rp
         JOIN roles r ON r.id = rp.role_id
         JOIN permissions p ON p.id = rp.permission_id
         WHERE r.key = $1
         ORDER BY p.key`,
        [role],
      );
      expect(grants.rows.map((row) => row.key)).toEqual(
        [...ROLE_GRANTS[role]].sort(),
      );
    }
  });

  it("loads the chart, company defaults, commission rule, and equipment types", async () => {
    const accounts = await pool.query<{
      code: string;
      account_type: string;
      normal_balance: string;
    }>("SELECT code, account_type, normal_balance FROM accounts ORDER BY code");
    expect(accounts.rows).toEqual(
      CHART_OF_ACCOUNTS.map((account) => ({
        code: account.code,
        account_type: account.accountType,
        normal_balance: account.normalBalance,
      })),
    );

    const settings = await pool.query<{
      timezone: string;
      business_day_start_minute: number;
      currency_code: string;
      currency_scale: number;
    }>(
      `SELECT timezone, business_day_start_minute, currency_code, currency_scale
       FROM company_settings WHERE id = $1`,
      [COMPANY_SETTINGS_ID],
    );
    expect(settings.rows).toEqual([
      {
        timezone: BUSINESS_DAY.timeZone,
        business_day_start_minute: BUSINESS_DAY.startHour * 60,
        currency_code: CURRENCY.code,
        currency_scale: CURRENCY.scale,
      },
    ]);

    const rule = await pool.query<{ found: boolean }>(
      `SELECT true AS found FROM commission_rules
       WHERE id = $1::uuid AND scope = 'COMPANY' AND captain_id IS NULL
         AND rate = 0.2 AND priority = $2`,
      [BASE_COMMISSION_RULE.id, BASE_COMMISSION_RULE.priority],
    );
    expect(rule.rowCount).toBe(1);

    const equipment = await pool.query<{ code: string }>(
      "SELECT code FROM equipment_types ORDER BY code",
    );
    expect(equipment.rows.map((row) => row.code)).toEqual(
      STARTER_EQUIPMENT_TYPES.map((type) => type.code).sort(),
    );

    const systemUser = await pool.query<{ status: string }>(
      "SELECT status FROM users WHERE id = $1::uuid",
      [SYSTEM_USER_ID],
    );
    expect(systemUser.rows[0]?.status).toBe("DEACTIVATED");
  });

  it("stores the status and posting enums used by the domain", async () => {
    await expect(enumLabels("order_status")).resolves.toEqual([
      ...ORDER_STATUSES,
    ]);
    await expect(enumLabels("posting_kind")).resolves.toEqual([
      ...POSTING_KINDS,
    ]);
    await expect(enumLabels("custody_movement_type")).resolves.toEqual([
      ...CUSTODY_MOVEMENT_TYPES,
    ]);
  });
});

describe("database invariants", () => {
  it("keeps the partial unique indexes and immutability triggers", async () => {
    const indexes = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
      [
        [
          "order_assignments_one_current_idx",
          "order_purchases_one_recorded_idx",
          "customer_collections_one_open_idx",
          "equipment_assignments_one_active_idx",
          "sessions_one_active_per_device_idx",
          "password_reset_tokens_one_open_idx",
        ],
      ],
    );
    expect(indexes.rowCount).toBe(6);

    const triggers = await pool.query<{ tgname: string }>(
      `SELECT tgname FROM pg_trigger
       WHERE tgname = ANY($1::text[]) AND NOT tgisinternal`,
      [
        [
          "journal_entries_balanced",
          "journal_entries_immutable",
          "equipment_assignments_one_active_idx",
        ],
      ],
    );
    expect(triggers.rows.map((row) => row.tgname).sort()).toEqual([
      "journal_entries_balanced",
      "journal_entries_immutable",
    ]);
  });

  it("rejects two current assignments and allows the same captain after release", async () => {
    await expectRejected(async (client) => {
      const fixture = await assignedOrder(client);
      await client.query(
        `INSERT INTO order_assignments (order_id, captain_id, method, assigned_by_id)
         VALUES ($1, $2, 'CLAIM', $3)`,
        [fixture.orderId, fixture.captainId, fixture.userId],
      );
    });

    await expectAccepted(async (client) => {
      const fixture = await assignedOrder(client);
      await client.query(
        `UPDATE order_assignments
         SET released_at = now(), released_by_id = $2, release_reason = 'reassign'
         WHERE id = $1`,
        [fixture.assignmentId, fixture.userId],
      );
      await client.query(
        `UPDATE orders
         SET status = 'AVAILABLE', assigned_captain_id = NULL
         WHERE id = $1`,
        [fixture.orderId],
      );
      await client.query(
        `UPDATE orders
         SET status = 'ASSIGNED', assigned_captain_id = $2
         WHERE id = $1`,
        [fixture.orderId, fixture.captainId],
      );
      await client.query(
        `INSERT INTO order_assignments (order_id, captain_id, method, assigned_by_id)
         VALUES ($1, $2, 'MANUAL', $3)`,
        [fixture.orderId, fixture.captainId, fixture.userId],
      );
    });
  });

  it("rejects a second active equipment assignment and allows one after return", async () => {
    await expectRejected(async (client) => {
      const fixture = await equipmentFixture(client);
      await client.query(
        `INSERT INTO equipment_assignments (item_id, captain_id, assigned_by_id)
         VALUES ($1, $2, $3)`,
        [fixture.itemId, fixture.captainId, fixture.userId],
      );
    });

    await expectAccepted(async (client) => {
      const fixture = await equipmentFixture(client);
      await client.query(
        `UPDATE equipment_assignments
         SET returned_at = now(), returned_by_id = $2, return_condition = 'GOOD'
         WHERE id = $1`,
        [fixture.assignmentId, fixture.userId],
      );
      await client.query(
        `INSERT INTO equipment_assignments (item_id, captain_id, assigned_by_id)
         VALUES ($1, $2, $3)`,
        [fixture.itemId, fixture.captainId, fixture.userId],
      );
    });
  });

  it("rejects an unbalanced journal and a later edit of a balanced one", async () => {
    await expectRejected(async (client) => {
      const entryId = await journalEntry(client, 100, 40);
      expect(entryId).toBeTruthy();
    });

    await expectRejected(async (client) => {
      const entryId = await journalEntry(client, 100, 100);
      await client.query("SET CONSTRAINTS ALL IMMEDIATE");
      await client.query(
        "UPDATE journal_lines SET memo = 'changed' WHERE entry_id = $1",
        [entryId],
      );
    });
  });

  it("rejects a carry-forward that posts company cash", async () => {
    await expectRejected(async (client) => {
      const userId = await insertUser(client);
      const captainId = await insertCaptain(client, userId);
      const first = await insertCustody(
        client,
        captainId,
        userId,
        "2026-11-14",
      );
      const second = await insertCustody(
        client,
        captainId,
        userId,
        "2026-11-15",
      );
      const entryId = await journalEntry(client, 50, 50);
      await client.query(
        `INSERT INTO custody_movements
           (custody_id, type, amount, currency_code, counter_custody_id, journal_entry_id, created_by_id)
         VALUES ($1, 'CARRY_FORWARD', 50, 'SYP', $2, $3, $4)`,
        [second, first, entryId, userId],
      );
    });
  });

  it("rejects a business expense whose journal does not point back at it", async () => {
    await expectRejected(async (client) => {
      const userId = await insertUser(client);
      await client.query(
        `INSERT INTO business_expenses
           (amount, currency_code, category, description, incurred_on, created_by_id)
         VALUES (1000, 'SYP', 'RENT', 'test', '2026-11-14', $1)`,
        [userId],
      );
    });

    await expectAccepted(async (client) => {
      const userId = await insertUser(client);
      const expenseId = crypto.randomUUID();
      const entryId = await journalEntry(client, 1000, 1000, {
        sourceId: expenseId,
        sourceType: JOURNAL_SOURCE.businessExpense,
        postingKind: "OPERATING_EXPENSE",
        debitCode: "6100",
        creditCode: "1100",
      });
      await client.query(
        `INSERT INTO business_expenses
           (id, amount, currency_code, category, description, incurred_on, journal_entry_id, created_by_id)
         VALUES ($1, 1000, 'SYP', 'RENT', 'test', '2026-11-14', $2, $3)`,
        [expenseId, entryId, userId],
      );
    });
  });

  it("rejects a snapshot that breaks the customer-total identity", async () => {
    await expectRejected(async (client) => {
      const userId = await insertUser(client);
      const orderId = await insertDraftOrder(client, userId);
      await client.query(
        `INSERT INTO order_financial_snapshots (
           order_id, sequence, currency_code, items_subtotal, delivery_fee, customer_total,
           commission_rate, commission_amount, captain_delivery_earning,
           commission_rule_id, captured_by_id
         ) VALUES ($1, 1, 'SYP', 100000, 20000, 100000, 0.2, 4000, 16000, $2::uuid, $3)`,
        [orderId, BASE_COMMISSION_RULE.id, userId],
      );
    });
  });
});

async function enumLabels(typeName: string): Promise<string[]> {
  const result = await pool.query<{ enumlabel: string }>(
    `SELECT e.enumlabel
     FROM pg_enum e
     JOIN pg_type t ON t.oid = e.enumtypid
     WHERE t.typname = $1
     ORDER BY e.enumsortorder`,
    [typeName],
  );
  return result.rows.map((row) => row.enumlabel);
}

async function expectRejected(
  run: (client: pg.PoolClient) => Promise<void>,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    try {
      await run(client);
      await client.query("SET CONSTRAINTS ALL IMMEDIATE");
    } catch (error) {
      const code = errorCode(error);
      if (!code || !CONSTRAINT_CODES.has(code)) {
        throw error;
      }
      return;
    }
    throw new Error("expected the database to reject the change");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

async function expectAccepted(
  run: (client: pg.PoolClient) => Promise<void>,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await run(client);
    await client.query("SET CONSTRAINTS ALL IMMEDIATE");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = error.code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

async function insertUser(client: pg.PoolClient): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO users (username, display_name, password_hash, status)
     VALUES (left('t' || replace(gen_random_uuid()::text, '-', ''), 24), 'Test', '!disabled', 'ACTIVE')
     RETURNING id`,
  );
  return requiredId(result.rows[0]?.id);
}

async function insertCaptain(
  client: pg.PoolClient,
  userId: string,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO captain_profiles (user_id, max_active_orders)
     VALUES ($1, 2)
     RETURNING id`,
    [userId],
  );
  return requiredId(result.rows[0]?.id);
}

async function insertDraftOrder(
  client: pg.PoolClient,
  createdBy: string,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO orders (code, customer_name, customer_phone, created_by_id)
     VALUES (left('t' || replace(gen_random_uuid()::text, '-', ''), 20), 'Customer', '1', $1)
     RETURNING id`,
    [createdBy],
  );
  return requiredId(result.rows[0]?.id);
}

async function insertCustody(
  client: pg.PoolClient,
  captainId: string,
  openedBy: string,
  businessDate: string,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO daily_custodies
       (captain_id, business_date, currency_code, opening_balance, opened_by_id)
     VALUES ($1, $2::date, 'SYP', 0, $3)
     RETURNING id`,
    [captainId, businessDate, openedBy],
  );
  return requiredId(result.rows[0]?.id);
}

type JournalOptions = {
  sourceId?: string;
  sourceType?: string;
  postingKind?: string;
  debitCode?: string;
  creditCode?: string;
};

async function journalEntry(
  client: pg.PoolClient,
  debit: number,
  credit: number,
  options: JournalOptions = {},
): Promise<string> {
  const debitCode = options.debitCode ?? "1200";
  const creditCode = options.creditCode ?? "1100";
  const accounts = await client.query<{ code: string; id: string }>(
    "SELECT code, id FROM accounts WHERE code = ANY($1::text[])",
    [[debitCode, creditCode]],
  );
  const debitAccount = accounts.rows.find((row) => row.code === debitCode)?.id;
  const creditAccount = accounts.rows.find(
    (row) => row.code === creditCode,
  )?.id;
  if (!debitAccount || !creditAccount) {
    throw new Error("chart of accounts is missing");
  }
  const sourceId = options.sourceId ?? crypto.randomUUID();
  const entry = await client.query<{ id: string }>(
    `INSERT INTO journal_entries
       (currency_code, posting_kind, source_type, source_id, description, created_by_id)
     VALUES ('SYP', $1::posting_kind, $2, $3::uuid, 'test', $4::uuid)
     RETURNING id`,
    [
      options.postingKind ?? "CUSTODY_ISSUE",
      options.sourceType ?? JOURNAL_SOURCE.custodyMovement,
      sourceId,
      SYSTEM_USER_ID,
    ],
  );
  const entryId = requiredId(entry.rows[0]?.id);
  await client.query(
    `INSERT INTO journal_lines (entry_id, account_id, debit, credit, currency_code)
     VALUES ($1, $2, $3, 0, 'SYP'), ($1, $4, 0, $5, 'SYP')`,
    [entryId, debitAccount, debit, creditAccount, credit],
  );
  return entryId;
}

async function assignedOrder(client: pg.PoolClient): Promise<{
  userId: string;
  captainId: string;
  orderId: string;
  assignmentId: string;
}> {
  const userId = await insertUser(client);
  const captainId = await insertCaptain(client, userId);
  const orderId = await insertDraftOrder(client, userId);
  const snapshot = await client.query<{ id: string }>(
    `INSERT INTO order_financial_snapshots (
       order_id, sequence, currency_code, items_subtotal, delivery_fee, customer_total,
       commission_rate, commission_amount, captain_delivery_earning,
       commission_rule_id, captured_by_id
     ) VALUES ($1, 1, 'SYP', 100000, 20000, 120000, 0.2, 4000, 16000, $2::uuid, $3)
     RETURNING id`,
    [orderId, BASE_COMMISSION_RULE.id, userId],
  );
  const snapshotId = requiredId(snapshot.rows[0]?.id);
  await client.query(
    `UPDATE orders
     SET status = 'ASSIGNED', assigned_captain_id = $2, current_snapshot_id = $3
     WHERE id = $1`,
    [orderId, captainId, snapshotId],
  );
  const assignment = await client.query<{ id: string }>(
    `INSERT INTO order_assignments (order_id, captain_id, method, assigned_by_id)
     VALUES ($1, $2, 'CLAIM', $3)
     RETURNING id`,
    [orderId, captainId, userId],
  );
  return {
    userId,
    captainId,
    orderId,
    assignmentId: requiredId(assignment.rows[0]?.id),
  };
}

async function equipmentFixture(client: pg.PoolClient): Promise<{
  userId: string;
  captainId: string;
  itemId: string;
  assignmentId: string;
}> {
  const userId = await insertUser(client);
  const captainId = await insertCaptain(client, userId);
  const type = await client.query<{ id: string }>(
    `INSERT INTO equipment_types (code, name)
     VALUES (left('t' || replace(gen_random_uuid()::text, '-', ''), 12), 'Test')
     RETURNING id`,
  );
  const item = await client.query<{ id: string }>(
    `INSERT INTO equipment_items (type_id, asset_code)
     VALUES ($1, left('t' || replace(gen_random_uuid()::text, '-', ''), 16))
     RETURNING id`,
    [requiredId(type.rows[0]?.id)],
  );
  const itemId = requiredId(item.rows[0]?.id);
  const assignment = await client.query<{ id: string }>(
    `INSERT INTO equipment_assignments (item_id, captain_id, assigned_by_id)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [itemId, captainId, userId],
  );
  return {
    userId,
    captainId,
    itemId,
    assignmentId: requiredId(assignment.rows[0]?.id),
  };
}

function requiredId(id: string | undefined): string {
  if (!id) {
    throw new Error("insert did not return an id");
  }
  return id;
}
