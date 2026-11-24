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
    expect(migration).toContain(invariants.trim());
  });
});
