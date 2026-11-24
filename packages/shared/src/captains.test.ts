import { describe, expect, it } from "vitest";
import {
  claimBlock,
  percentToRate,
  rateToPercent,
  selectCommissionRule,
  type CommissionCandidate,
} from "./captains.js";

const company = (
  patch: Partial<CommissionCandidate> = {},
): CommissionCandidate => ({
  id: "company",
  scope: "COMPANY",
  captainId: null,
  rate: "0.200000",
  priority: 0,
  effectiveFrom: "2026-01-01",
  effectiveTo: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...patch,
});

const captain = (
  patch: Partial<CommissionCandidate> = {},
): CommissionCandidate => ({
  id: "captain",
  scope: "CAPTAIN",
  captainId: "cap-1",
  rate: "0.100000",
  priority: 0,
  effectiveFrom: "2026-01-01",
  effectiveTo: null,
  createdAt: "2026-02-01T00:00:00.000Z",
  ...patch,
});

describe("claimBlock", () => {
  const open = {
    status: "ACTIVE" as const,
    availability: "AVAILABLE" as const,
    activeOrderCount: 0,
    maxActiveOrders: 2,
  };

  it("lets an available captain under the personal limit claim", () => {
    expect(claimBlock(open)).toBeNull();
  });

  it("blocks a suspended or deactivated account before availability", () => {
    expect(claimBlock({ ...open, status: "SUSPENDED", availability: "AVAILABLE" })).toBe(
      "suspended",
    );
    expect(claimBlock({ ...open, status: "DEACTIVATED" })).toBe("deactivated");
  });

  it("blocks an unavailable captain and a captain at the personal limit", () => {
    expect(claimBlock({ ...open, availability: "UNAVAILABLE" })).toBe(
      "unavailable",
    );
    expect(claimBlock({ ...open, activeOrderCount: 2, maxActiveOrders: 2 })).toBe(
      "at_capacity",
    );
  });
});

describe("selectCommissionRule", () => {
  const on = "2026-11-15";

  it("prefers the captain rule over the company rule", () => {
    const chosen = selectCommissionRule([company(), captain()], {
      captainId: "cap-1",
      on,
    });
    expect(chosen?.id).toBe("captain");
  });

  it("uses the company rule when the captain has none", () => {
    const chosen = selectCommissionRule(
      [company(), captain({ captainId: "other" })],
      { captainId: "cap-1", on },
    );
    expect(chosen?.id).toBe("company");
  });

  it("breaks ties by priority, then later start, then earlier creation", () => {
    const older = captain({
      id: "older",
      priority: 3,
      effectiveFrom: "2026-03-01",
      createdAt: "2026-01-02T00:00:00.000Z",
    });
    const laterStart = captain({
      id: "later",
      priority: 3,
      effectiveFrom: "2026-06-01",
      createdAt: "2026-05-01T00:00:00.000Z",
    });
    const higher = captain({ id: "higher", priority: 4 });
    expect(
      selectCommissionRule([older, laterStart], { captainId: "cap-1", on })?.id,
    ).toBe("later");
    expect(
      selectCommissionRule([older, higher], { captainId: "cap-1", on })?.id,
    ).toBe("higher");
    const first = captain({
      id: "first",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    const second = captain({
      id: "second",
      createdAt: "2026-01-03T00:00:00.000Z",
    });
    expect(
      selectCommissionRule([second, first], { captainId: "cap-1", on })?.id,
    ).toBe("first");
  });

  it("ignores rules outside the business date and returns null when none apply", () => {
    const expired = company({ effectiveTo: "2026-06-01" });
    const future = company({ id: "future", effectiveFrom: "2026-12-01" });
    expect(
      selectCommissionRule([expired, future], { captainId: "cap-1", on }),
    ).toBeNull();
  });
});

describe("percentToRate", () => {
  it("stores a percent as a six-digit fraction", () => {
    expect(percentToRate("20")).toBe("0.200000");
    expect(percentToRate("20.5٪")).toBe("0.205000");
    expect(percentToRate("100")).toBe("1.000000");
    expect(rateToPercent("0.200000")).toBe("20");
  });

  it("rejects a percent outside 0 to 100 or with too many decimals", () => {
    expect(percentToRate("100.1")).toBeNull();
    expect(percentToRate("-1")).toBeNull();
    expect(percentToRate("20.12345")).toBeNull();
  });
});
