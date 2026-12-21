import type { PermissionKey, RoleKey } from "./permissions.js";

export const AUTH_PLATFORMS = ["web", "ios", "android"] as const;

export type AuthPlatform = (typeof AUTH_PLATFORMS)[number];

export type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  roles: RoleKey[];
  permissions: PermissionKey[];
};

export type OwnProfile = {
  displayName: string;
  phone: string;
  username: string;
};

export type AuthTokens = {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: string;
  refreshExpiresAt: string;
  deviceId: string;
};

export type AuthSuccess = {
  user: AuthUser;
  tokens: AuthTokens;
};

export type Workspace = "admin" | "mobile";

export function workspaceFor(roles: readonly RoleKey[]): Workspace {
  if (roles.includes("ADMIN") || roles.includes("CONTROLLER")) {
    return "admin";
  }
  return "mobile";
}
