import { Decimal } from "decimal.js";
import type { UserStatus } from "./staff.js";

export const CAPTAIN_AVAILABILITY = ["AVAILABLE", "UNAVAILABLE"] as const;

export type CaptainAvailability = (typeof CAPTAIN_AVAILABILITY)[number];

export const COMMISSION_SCOPES = ["COMPANY", "CAPTAIN"] as const;

export type CommissionScope = (typeof COMMISSION_SCOPES)[number];

export const CLAIM_BLOCKS = [
  "deactivated",
  "suspended",
  "unavailable",
  "at_capacity",
] as const;

export type ClaimBlock = (typeof CLAIM_BLOCKS)[number];

export type CaptainProfileView = {
  id: string;
  userId: string;
  displayName: string;
  phone: string | null;
  status: UserStatus;
  availability: CaptainAvailability;
  maxActiveOrders: number;
  activeOrderCount: number;
  claimBlock: ClaimBlock | null;
  notes: string | null;
};

/** Latest captain position shown on the live dispatch map. */
export type CaptainMapPin = {
  id: string;
  displayName: string;
  phone: string | null;
  availability: CaptainAvailability;
  activeOrderCount: number;
  latitude: number;
  longitude: number;
  at: string;
};

export type CommissionCandidate = {
  id: string;
  scope: CommissionScope;
  captainId: string | null;
  rate: string;
  priority: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: string;
};

export type CommissionRuleView = CommissionCandidate & {
  captainName: string | null;
  note: string | null;
};

const PERCENT =
  /^(?:100(?:\.0{1,4})?|(?:0|[1-9]\d?)(?:\.\d{1,4})?)$/;

export function percentToRate(percent: string): string | null {
  const trimmed = percent.trim().replace(/[%٪]/g, "");
  if (!PERCENT.test(trimmed)) {
    return null;
  }
  const rate = new Decimal(trimmed).div(100);
  if (rate.lt(0) || rate.gt(1)) {
    return null;
  }
  return rate.toFixed(6);
}

export function rateToPercent(rate: string): string {
  return new Decimal(rate).mul(100).toFixed(4).replace(/\.?0+$/, "");
}

export function claimBlock(input: {
  status: UserStatus;
  availability: CaptainAvailability;
  activeOrderCount: number;
  maxActiveOrders: number;
}): ClaimBlock | null {
  if (input.status === "DEACTIVATED") {
    return "deactivated";
  }
  if (input.status === "SUSPENDED") {
    return "suspended";
  }
  if (input.availability !== "AVAILABLE") {
    return "unavailable";
  }
  if (input.activeOrderCount >= input.maxActiveOrders) {
    return "at_capacity";
  }
  return null;
}

function isActiveOn(rule: CommissionCandidate, on: string): boolean {
  if (rule.effectiveFrom > on) {
    return false;
  }
  return rule.effectiveTo === null || rule.effectiveTo >= on;
}

function byDeterministicRank(
  left: CommissionCandidate,
  right: CommissionCandidate,
): number {
  if (left.priority !== right.priority) {
    return right.priority - left.priority;
  }
  if (left.effectiveFrom !== right.effectiveFrom) {
    return left.effectiveFrom < right.effectiveFrom ? 1 : -1;
  }
  if (left.createdAt !== right.createdAt) {
    return left.createdAt < right.createdAt ? -1 : 1;
  }
  if (left.id === right.id) {
    return 0;
  }
  return left.id < right.id ? -1 : 1;
}

/** Captain rules beat company rules. Ties break by priority, then later start, then earlier creation. */
export function selectCommissionRule(
  rules: readonly CommissionCandidate[],
  input: { captainId: string; on: string },
): CommissionCandidate | null {
  const active = rules.filter(
    (rule) =>
      isActiveOn(rule, input.on) &&
      (rule.scope === "COMPANY"
        ? rule.captainId === null
        : rule.captainId === input.captainId),
  );
  const captainRules = active.filter((rule) => rule.scope === "CAPTAIN");
  const pool =
    captainRules.length > 0
      ? captainRules
      : active.filter((rule) => rule.scope === "COMPANY");
  return [...pool].sort(byDeterministicRank)[0] ?? null;
}
