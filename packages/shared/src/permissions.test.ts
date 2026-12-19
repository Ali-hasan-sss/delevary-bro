import { describe, expect, it } from "vitest";
import { PERMISSIONS, ROLE_GRANTS, ROLE_KEYS } from "./permissions.js";

describe("permission catalog", () => {
  it("keeps stable unique keys", () => {
    const keys = PERMISSIONS.map((permission) => permission.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain("orders.claim");
    expect(keys).toContain("captains.limits.manage");
    expect(keys).toContain("business_expenses.manage");
  });

  it("gives the administrator every key and keeps the other roles inside the catalog", () => {
    const catalog = new Set(PERMISSIONS.map((permission) => permission.key));
    expect([...ROLE_GRANTS.ADMIN].sort()).toEqual([...catalog].sort());
    for (const role of ROLE_KEYS) {
      for (const key of ROLE_GRANTS[role]) {
        expect(catalog.has(key)).toBe(true);
      }
    }
  });

  it("keeps manual dispatch, finance setup, and other captains off the default grants", () => {
    expect(ROLE_GRANTS.CONTROLLER).toContain("dispatch.assign");
    expect(ROLE_GRANTS.CONTROLLER).not.toContain("dispatch.release");
    expect(ROLE_GRANTS.CONTROLLER).not.toContain("roles.manage");
    expect(ROLE_GRANTS.CONTROLLER).not.toContain("commission.manage");
    expect(ROLE_GRANTS.CONTROLLER).not.toContain("settings.manage");
    expect(ROLE_GRANTS.CONTROLLER).not.toContain("business_expenses.manage");
    expect(ROLE_GRANTS.CONTROLLER).toContain("custody.issue");
    expect(ROLE_GRANTS.CONTROLLER).toContain("equipment.assign");
    expect(ROLE_GRANTS.CONTROLLER).toContain("customers.read");
    expect(ROLE_GRANTS.CONTROLLER).toContain("customers.manage");
    expect(ROLE_GRANTS.CONTROLLER).toContain("stores.read");
    expect(ROLE_GRANTS.CONTROLLER).toContain("stores.manage");
    expect(ROLE_GRANTS.CAPTAIN).not.toContain("stores.read");
    expect(ROLE_GRANTS.CONTROLLER).not.toContain("collections.verify");
    expect(ROLE_GRANTS.CONTROLLER).not.toContain("settlements.create");
    expect(ROLE_GRANTS.CAPTAIN).not.toContain("orders.read.all");
    expect(ROLE_GRANTS.CAPTAIN).not.toContain("custody.read.all");
    expect(ROLE_GRANTS.CAPTAIN).not.toContain("custody.return");
    expect(ROLE_GRANTS.CAPTAIN).toContain("orders.claim");
  });
});
