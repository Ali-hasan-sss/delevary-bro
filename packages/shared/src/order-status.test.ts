import { describe, expect, it } from "vitest";
import { ACTIVE_ORDER_STATUSES, ORDER_STATUSES } from "./order-status.js";

describe("order statuses", () => {
  it("uses one active-capacity set", () => {
    expect(ACTIVE_ORDER_STATUSES).toEqual([
      "ASSIGNED",
      "PICKING_UP",
      "PICKED_UP",
      "ON_THE_WAY",
    ]);
    expect(ACTIVE_ORDER_STATUSES).not.toContain("DELIVERED");
    for (const status of ACTIVE_ORDER_STATUSES) {
      expect(ORDER_STATUSES).toContain(status);
    }
    expect(ACTIVE_ORDER_STATUSES).not.toContain("COMPLETED");
    expect(ACTIVE_ORDER_STATUSES).not.toContain("AVAILABLE");
    expect(ACTIVE_ORDER_STATUSES).not.toContain("CANCELLED");
    expect(ACTIVE_ORDER_STATUSES).not.toContain("DRAFT");
  });
});
