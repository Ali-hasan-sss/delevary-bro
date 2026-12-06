import { PERMISSIONS, type AuthUser, type PermissionKey } from "@delivery/shared";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const CONFIGURED_API_URL =
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000";
const SESSION_KEY = "delivery-bro.session";
const LEGACY_REFRESH_KEY = "delivery-bro.refresh";
/** Refresh a minute before access expiry; avoid network on every remount. */
const ACCESS_SKEW_MS = 60_000;

export type Session = {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: string;
};

/** In-memory session so concurrent 401s share one refresh and Fast Refresh keeps tokens. */
let memorySession: Session | null = null;
let rotation: Promise<RotateResult> | null = null;

type RotateResult =
  | { status: "ok"; session: Session }
  | { status: "revoked"; session: null }
  | { status: "offline"; session: null };

export function peekSession(): Session | null {
  return memorySession;
}

export function appVersion(): string {
  return Constants.expoConfig?.version?.trim() || "0.0.0";
}

export function appRequestHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set("x-app-version", appVersion());
  return headers;
}

export function apiUrl(): string {
  if (!__DEV__) {
    return CONFIGURED_API_URL;
  }
  const hostUri =
    Constants.expoConfig?.hostUri ?? Constants.expoGoConfig?.debuggerHost;
  const host = hostUri?.split(":")[0];
  if (!host || host === "localhost" || host === "127.0.0.1") {
    return CONFIGURED_API_URL;
  }
  const match = /^(https?:\/\/)([^/:]+)(:\d+)?/.exec(CONFIGURED_API_URL);
  if (!match) {
    return `http://${host}:4000`;
  }
  return `${match[1] ?? "http://"}${host}${match[3] ?? ":4000"}`;
}

export async function saveSession(session: Session): Promise<boolean> {
  memorySession = session;
  const payload = JSON.stringify({
    user: session.user,
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    accessExpiresAt: session.accessExpiresAt,
  });
  try {
    await writeStore(SESSION_KEY, payload);
    // Drop legacy refresh-only key if present.
    await deleteStore(LEGACY_REFRESH_KEY);
    return true;
  } catch {
    // Memory still holds the session for this JS runtime.
    return Platform.OS === "web" ? true : false;
  }
}

export async function clearSession(): Promise<void> {
  memorySession = null;
  await deleteStore(SESSION_KEY);
  await deleteStore(LEGACY_REFRESH_KEY);
}

export async function restoreSession(): Promise<Session | null> {
  if (memorySession && accessStillFresh(memorySession)) {
    return memorySession;
  }
  const stored = await loadStoredSession();
  if (!stored) {
    return memorySession;
  }
  memorySession = stored;
  if (accessStillFresh(stored)) {
    return stored;
  }
  const renewed = await rotate(stored.refreshToken);
  if (renewed.status === "ok") {
    return renewed.session;
  }
  if (renewed.status === "offline") {
    // Keep the cached session while the API is briefly unreachable (common in
    // local reload / Fast Refresh). Requests will retry refresh on 401.
    return stored;
  }
  await clearSession();
  return null;
}

export async function rotate(refreshToken: string): Promise<RotateResult> {
  // Stale callers still holding an old refresh token after a successful rotate
  // must not hit the API again — reuse detection would revoke the family.
  if (memorySession && memorySession.refreshToken !== refreshToken) {
    return { status: "ok", session: memorySession };
  }
  if (rotation) {
    return rotation;
  }
  const token = memorySession?.refreshToken ?? refreshToken;
  const pending = requestRotation(token).finally(() => {
    rotation = null;
  });
  rotation = pending;
  return pending;
}

async function requestRotation(refreshToken: string): Promise<RotateResult> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl()}/auth/refresh`, {
      method: "POST",
      headers: appRequestHeaders({ "content-type": "application/json" }),
      body: JSON.stringify({ refreshToken }),
    });
  } catch {
    return { status: "offline", session: null };
  }
  const body: unknown = await response.json().catch(() => null);
  const session = readSession(body);
  if (response.ok && session) {
    await saveSession(session);
    return { status: "ok", session };
  }

  // Another request may have already rotated; prefer the newer in-memory token.
  if (memorySession && memorySession.refreshToken !== refreshToken) {
    return { status: "ok", session: memorySession };
  }
  const stored = await loadStoredSession();
  if (stored && stored.refreshToken !== refreshToken) {
    memorySession = stored;
    return { status: "ok", session: stored };
  }
  return { status: "revoked", session: null };
}

export async function endSession(session: Session): Promise<void> {
  let access = session.accessToken;
  const expiresAt = new Date(session.accessExpiresAt).getTime();
  if (Number.isFinite(expiresAt) && expiresAt - Date.now() < 5_000) {
    const renewed = await rotate(session.refreshToken);
    if (renewed.status === "ok") {
      access = renewed.session.accessToken;
    }
  }
  await fetch(`${apiUrl()}/auth/logout`, {
    method: "POST",
    headers: appRequestHeaders({ authorization: `Bearer ${access}` }),
  }).catch(() => undefined);
  await clearSession();
}

function accessStillFresh(session: Session): boolean {
  const expiresAt = new Date(session.accessExpiresAt).getTime();
  return Number.isFinite(expiresAt) && expiresAt - Date.now() > ACCESS_SKEW_MS;
}

async function loadStoredSession(): Promise<Session | null> {
  const raw = await readStore(SESSION_KEY);
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      const session = readStoredSession(parsed);
      if (session) {
        return session;
      }
    } catch {
      /* fall through to legacy */
    }
  }
  // Migrate legacy refresh-only storage once.
  const legacyRefresh = await readStore(LEGACY_REFRESH_KEY);
  if (!legacyRefresh) {
    return null;
  }
  const renewed = await requestRotation(legacyRefresh);
  if (renewed.status === "ok") {
    return renewed.session;
  }
  return null;
}

async function writeStore(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    if (typeof localStorage === "undefined") {
      throw new Error("localStorage unavailable");
    }
    localStorage.setItem(key, value);
    return;
  }
  if (!(await SecureStore.isAvailableAsync().catch(() => false))) {
    throw new Error("secure store unavailable");
  }
  await SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

async function readStore(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    if (typeof localStorage === "undefined") {
      return null;
    }
    return localStorage.getItem(key);
  }
  if (!(await SecureStore.isAvailableAsync().catch(() => false))) {
    return null;
  }
  return SecureStore.getItemAsync(key).catch(() => null);
}

async function deleteStore(key: string): Promise<void> {
  if (Platform.OS === "web") {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(key);
    }
    return;
  }
  if (!(await SecureStore.isAvailableAsync().catch(() => false))) {
    return;
  }
  await SecureStore.deleteItemAsync(key).catch(() => undefined);
}

const PERMISSION_KEYS = new Set<string>(PERMISSIONS.map((item) => item.key));

function readPermissions(value: unknown): PermissionKey[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is PermissionKey =>
      typeof item === "string" && PERMISSION_KEYS.has(item),
  );
}

function readStoredSession(body: unknown): Session | null {
  if (!body || typeof body !== "object") {
    return null;
  }
  const record = body as Record<string, unknown>;
  if (
    typeof record.accessToken !== "string" ||
    typeof record.refreshToken !== "string" ||
    typeof record.accessExpiresAt !== "string" ||
    !record.user ||
    typeof record.user !== "object"
  ) {
    return null;
  }
  const userRecord = record.user as Record<string, unknown>;
  if (
    typeof userRecord.id !== "string" ||
    typeof userRecord.username !== "string" ||
    typeof userRecord.displayName !== "string" ||
    !Array.isArray(userRecord.roles)
  ) {
    return null;
  }
  const roles = userRecord.roles.filter(
    (role): role is AuthUser["roles"][number] =>
      role === "ADMIN" || role === "CONTROLLER" || role === "CAPTAIN",
  );
  return {
    accessToken: record.accessToken,
    refreshToken: record.refreshToken,
    accessExpiresAt: record.accessExpiresAt,
    user: {
      id: userRecord.id,
      username: userRecord.username,
      displayName: userRecord.displayName,
      roles,
      permissions: readPermissions(userRecord.permissions),
    },
  };
}

export function readSession(body: unknown): Session | null {
  if (
    !body ||
    typeof body !== "object" ||
    !("user" in body) ||
    !("tokens" in body)
  ) {
    return null;
  }
  const user = (body as { user: unknown }).user;
  const tokens = (body as { tokens: unknown }).tokens;
  if (
    !user ||
    typeof user !== "object" ||
    !tokens ||
    typeof tokens !== "object"
  ) {
    return null;
  }
  const userRecord = user as Record<string, unknown>;
  const tokenRecord = tokens as Record<string, unknown>;
  if (
    typeof userRecord.id !== "string" ||
    typeof userRecord.username !== "string" ||
    typeof userRecord.displayName !== "string" ||
    !Array.isArray(userRecord.roles) ||
    typeof tokenRecord.accessToken !== "string" ||
    typeof tokenRecord.refreshToken !== "string" ||
    typeof tokenRecord.accessExpiresAt !== "string"
  ) {
    return null;
  }
  const roles = userRecord.roles.filter(
    (role): role is AuthUser["roles"][number] =>
      role === "ADMIN" || role === "CONTROLLER" || role === "CAPTAIN",
  );
  return {
    accessToken: tokenRecord.accessToken,
    refreshToken: tokenRecord.refreshToken,
    accessExpiresAt: tokenRecord.accessExpiresAt,
    user: {
      id: userRecord.id,
      username: userRecord.username,
      displayName: userRecord.displayName,
      roles,
      permissions: readPermissions(userRecord.permissions),
    },
  };
}
