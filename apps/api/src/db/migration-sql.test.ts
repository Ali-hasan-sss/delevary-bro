import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("migration sql", () => {
  it("keeps the custom invariants inside the init migration", () => {
    const root = resolve(process.cwd(), "../..");
    const migration = readFileSync(
      resolve(root, "prisma/migrations/20261114000000_init/migration.sql"),
      "utf8",
    );
    const invariants = readFileSync(
      resolve(root, "prisma/sql/invariants.sql"),
      "utf8",
    );
    const appliedAtInit = invariants
      .replace(
        "AND customer_total = items_subtotal + wait_fee + delivery_fee",
        "AND customer_total = items_subtotal + delivery_fee",
      )
      .replace(
        `    AND commission_amount <= delivery_fee + wait_fee
    AND customer_total = items_subtotal + delivery_fee
    AND captain_delivery_earning >= 0
    AND (
      captain_delivery_earning = delivery_fee + wait_fee - commission_amount
      OR captain_delivery_earning = delivery_fee - commission_amount
    )`,
        `    AND commission_amount <= delivery_fee
    AND customer_total = items_subtotal + delivery_fee
    AND captain_delivery_earning = delivery_fee - commission_amount`,
      );
    expect(migration).toContain(appliedAtInit.trim());
    const waiting = readFileSync(
      resolve(
        root,
        "prisma/migrations/20261216180000_wait_fee_total_check/migration.sql",
      ),
      "utf8",
    );
    expect(waiting).toContain(
      "customer_total = items_subtotal + wait_fee + delivery_fee",
    );
    const commission = readFileSync(
      resolve(
        root,
        "prisma/migrations/20261220123000_wait_commission/migration.sql",
      ),
      "utf8",
    );
    expect(commission).toContain(
      "captain_delivery_earning = delivery_fee + wait_fee - commission_amount",
    );
  });
});
