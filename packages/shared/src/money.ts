import { Decimal } from "decimal.js";

/** Company currency. Whole Syrian pounds only. See docs/decisions/002-currency-business-day-custody.md */
export const CURRENCY = {
  code: "SYP",
  scale: 0,
  rounding: "up",
} as const;

export class MoneyInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyInputError";
  }
}

const WHOLE_AMOUNT = /^(0|[1-9]\d*)$/;
const RATE = /^(0|[1-9]\d*)(\.\d{1,6})?$/;

function assertWholeAmount(value: string, label: string): Decimal {
  if (!WHOLE_AMOUNT.test(value)) {
    throw new MoneyInputError(`${label} must be a whole number of SYP`);
  }
  return new Decimal(value);
}

export function customerTotal(
  itemsSubtotal: string,
  deliveryFee: string,
  waitingFee = "0",
): string {
  const items = assertWholeAmount(itemsSubtotal, "itemsSubtotal");
  const fee = assertWholeAmount(deliveryFee, "deliveryFee");
  const waiting = assertWholeAmount(waitingFee, "waitingFee");
  return items.plus(fee).plus(waiting).toFixed(0);
}

/** First 5 minutes are free. Each following full 5 minutes costs ratePerFive. */
export function waitingCharge(
  minutes: number,
  ratePerFive: string,
): { billedMinutes: number; fee: string } {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
    throw new MoneyInputError(
      "wait minutes must be a whole number from 0 to 1440",
    );
  }
  const rate = assertWholeAmount(ratePerFive, "waitBlockFee");
  if (minutes <= 5) {
    return { billedMinutes: 0, fee: "0" };
  }
  const blocks = Math.floor((minutes - 5) / 5);
  return {
    billedMinutes: blocks * 5,
    fee: rate.mul(blocks).toFixed(0),
  };
}

export function sumAmounts(values: readonly string[]): string {
  let total = new Decimal(0);
  for (const value of values) {
    total = total.plus(assertWholeAmount(value, "amount"));
  }
  return total.toFixed(0);
}

/** Base covers the first stop. Extra stops after the first each cost stopFee. */
export function deliveryFeeFromStops(
  base: string,
  stopCount: number,
  stopFee: string,
): string {
  if (!Number.isInteger(stopCount) || stopCount < 1) {
    throw new MoneyInputError("stopCount must be an integer of at least 1");
  }
  const baseAmount = assertWholeAmount(base, "base");
  const stopAmount = assertWholeAmount(stopFee, "stopFee");
  const extra = new Decimal(stopCount - 1).mul(stopAmount);
  return baseAmount.plus(extra).toFixed(0);
}

/** Captain commission is charged on delivery plus any billed wait. */
export function deliveryCommissionBase(
  deliveryFee: string,
  waitFee = "0",
): string {
  const fee = assertWholeAmount(deliveryFee, "deliveryFee");
  const waiting = assertWholeAmount(waitFee, "waitFee");
  return fee.plus(waiting).toFixed(0);
}

export function calculateCommission(
  deliveryFee: string,
  commissionRate: string,
): { commission: string; captainDeliveryEarning: string } {
  const fee = assertWholeAmount(deliveryFee, "deliveryFee");
  if (!RATE.test(commissionRate)) {
    throw new MoneyInputError(
      "commissionRate must be a decimal fraction from 0 to 1",
    );
  }
  const rate = new Decimal(commissionRate);
  if (rate.gt(1)) {
    throw new MoneyInputError(
      "commissionRate must be a decimal fraction from 0 to 1",
    );
  }
  const commission = fee.mul(rate).toDecimalPlaces(0, Decimal.ROUND_UP);
  const captainDeliveryEarning = fee.minus(commission);
  return {
    commission: commission.toFixed(0),
    captainDeliveryEarning: captainDeliveryEarning.toFixed(0),
  };
}
