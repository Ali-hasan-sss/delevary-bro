import type { RoleKey } from "./permissions.js";

export const USER_STATUSES = ["ACTIVE", "SUSPENDED", "DEACTIVATED"] as const;

export type UserStatus = (typeof USER_STATUSES)[number];

export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,62}$/;

export const PHONE_PATTERN = /^[0-9]{8,15}$/;

export function normalizePhone(value: string): string | null {
  const compact = value.trim().replace(/[\s().-]/g, "");
  const digits = compact.startsWith("+") ? compact.slice(1) : compact;
  if (!PHONE_PATTERN.test(digits)) {
    return null;
  }
  return digits;
}

export type StaffAccount = {
  id: string;
  username: string;
  displayName: string;
  phone: string | null;
  status: UserStatus;
  roles: RoleKey[];
  /** True when this account has stored an Expo push token. */
  pushReady: boolean;
};

export type StaffRoleOption = {
  key: RoleKey;
  name: string;
};
