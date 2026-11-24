import {
  PERMISSIONS,
  ROLE_KEYS,
  workspaceFor,
  type AuthSuccess,
  type AuthTokens,
  type AuthUser,
  type PermissionKey,
  type RoleKey,
} from "@delivery/shared";

export const ACCESS_COOKIE = "db_access";
export const REFRESH_COOKIE = "db_refresh";
export const DEVICE_COOKIE = "db_device";

const roleSet = new Set<string>(ROLE_KEYS);
const permissionSet = new Set<string>(PERMISSIONS.map((item) => item.key));

export function apiUrl(): string {
  return process.env.API_URL ?? "http://localhost:4000";
}

export function destinationFor(user: AuthUser): string {
  return workspaceFor(user.roles) === "admin" ? "/" : "/captain";
}

export function cookieBase(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

export function maxAgeUntil(iso: string): number {
  const seconds = Math.floor((new Date(iso).getTime() - Date.now()) / 1000);
  return Math.max(1, seconds);
}

export function errorMessage(body: unknown): string {
  if (body && typeof body === "object" && "error" in body) {
    const error = body.error;
    if (
      error &&
      typeof error === "object" &&
      "message" in error &&
      typeof error.message === "string" &&
      error.message.length > 0 &&
      error.message.length < 200
    ) {
      return error.message;
    }
  }
  return "تعذر تسجيل الدخول";
}

export function readAuthSuccess(body: unknown): AuthSuccess | null {
  if (
    !body ||
    typeof body !== "object" ||
    !("user" in body) ||
    !("tokens" in body)
  ) {
    return null;
  }
  const user = readUserBody((body as { user: unknown }).user);
  const tokens = readTokens((body as { tokens: unknown }).tokens);
  if (!user || !tokens) {
    return null;
  }
  return { user, tokens };
}

export function readUserBody(value: unknown): AuthUser | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== "string" ||
    typeof record.username !== "string" ||
    typeof record.displayName !== "string" ||
    !Array.isArray(record.roles) ||
    !Array.isArray(record.permissions)
  ) {
    return null;
  }
  const roles = record.roles.filter(
    (role): role is RoleKey => typeof role === "string" && roleSet.has(role),
  );
  const permissions = record.permissions.filter(
    (key): key is PermissionKey =>
      typeof key === "string" && permissionSet.has(key),
  );
  return {
    id: record.id,
    username: record.username,
    displayName: record.displayName,
    roles,
    permissions,
  };
}

function readTokens(value: unknown): AuthTokens | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.accessToken !== "string" ||
    typeof record.refreshToken !== "string" ||
    typeof record.accessExpiresAt !== "string" ||
    typeof record.refreshExpiresAt !== "string" ||
    typeof record.deviceId !== "string"
  ) {
    return null;
  }
  return {
    accessToken: record.accessToken,
    refreshToken: record.refreshToken,
    accessExpiresAt: record.accessExpiresAt,
    refreshExpiresAt: record.refreshExpiresAt,
    deviceId: record.deviceId,
  };
}
