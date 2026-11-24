import { describe, expect, it } from "vitest";
import {
  CHART_OF_ACCOUNTS,
  CUSTODY_MOVEMENT_TYPES,
  POSTING_KINDS,
} from "./accounting.js";

describe("chart of accounts", () => {
  it("matches the posting model", () => {
    const codes = CHART_OF_ACCOUNTS.map((account) => account.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toEqual([
      "1100",
      "1200",
      "1300",
      "1400",
      "2100",
      "4100",
      "6100",
      "6200",
    ]);
    expect(
      CHART_OF_ACCOUNTS.find((account) => account.code === "4100"),
    ).toMatchObject({
      accountType: "REVENUE",
      normalBalance: "CREDIT",
    });
    expect(
      CHART_OF_ACCOUNTS.find((account) => account.code === "2100"),
    ).toMatchObject({
      accountType: "LIABILITY",
      normalBalance: "CREDIT",
    });
    expect(
      CHART_OF_ACCOUNTS.find((account) => account.code === "1300")?.accountType,
    ).toBe("ASSET");
  });

  it("names the posting and custody movement kinds used by the schema", () => {
    expect(POSTING_KINDS).toContain("REVERSAL");
    expect(POSTING_KINDS).not.toContain("CARRY_FORWARD");
    expect(CUSTODY_MOVEMENT_TYPES).toContain("CARRY_FORWARD");
    expect(CUSTODY_MOVEMENT_TYPES).toContain("PURCHASE");
  });
});
