import { describe, expect, it } from "vitest";
import {
  MoneyInputError,
  calculateCommission,
  customerTotal,
  deliveryFeeFromStops,
  sumAmounts,
} from "./money.js";
import { parsePurchaseLines, summarizePurchases } from "./orders.js";

describe("customerTotal", () => {
  it("adds purchases and delivery fee", () => {
    expect(customerTotal("100000", "20000")).toBe("120000");
  });

  it("rejects fractional amounts", () => {
    expect(() => customerTotal("10.5", "1")).toThrow(MoneyInputError);
  });
});

describe("deliveryFeeFromStops", () => {
  it("charges only the base for one stop", () => {
    expect(deliveryFeeFromStops("5000", 1, "1000")).toBe("5000");
  });

  it("adds three stop fees for four stops", () => {
    expect(deliveryFeeFromStops("5000", 4, "1000")).toBe("8000");
  });

  it("rejects a stop count below one", () => {
    expect(() => deliveryFeeFromStops("5000", 0, "1000")).toThrow(MoneyInputError);
  });
});

describe("calculateCommission", () => {
  it("matches the confirmed 20 percent example", () => {
    expect(calculateCommission("20000", "0.20")).toEqual({
      commission: "4000",
      captainDeliveryEarning: "16000",
    });
  });

  it("rounds commission up and leaves the remainder to the captain", () => {
    expect(calculateCommission("10001", "0.20")).toEqual({
      commission: "2001",
      captainDeliveryEarning: "8000",
    });
  });

  it("keeps the delivery fee equal to commission plus captain earning", () => {
    const result = calculateCommission("10001", "0.20");
    expect(
      BigInt(result.commission) + BigInt(result.captainDeliveryEarning),
    ).toBe(10001n);
  });

  it("rounds a tiny fraction up to one pound", () => {
    expect(calculateCommission("1", "0.0001").commission).toBe("1");
  });

  it("rejects rates above 1 and fractional fees", () => {
    expect(() => calculateCommission("1000", "1.1")).toThrow(MoneyInputError);
    expect(() => calculateCommission("10.5", "0.2")).toThrow(MoneyInputError);
  });
});

describe("sumAmounts", () => {
  it("adds whole pound lines", () => {
    expect(sumAmounts(["1000", "2500", "0"])).toBe("3500");
  });
});

describe("purchase lines", () => {
  it("treats each non-empty line as an item", () => {
    expect(parsePurchaseLines("حليب\n\nخبز \nبيض")).toEqual([
      "حليب",
      "خبز",
      "بيض",
    ]);
    expect(parsePurchaseLines("حليب · خبز · بيض")).toEqual([
      "حليب",
      "خبز",
      "بيض",
    ]);
    expect(summarizePurchases([{ description: "حليب" }, { description: "خبز" }])).toBe(
      "حليب · خبز",
    );
  });
});
