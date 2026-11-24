import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { AuthSuccess, AuthTokens, AuthUser } from "@delivery/shared";
import {
  ACCESS_COOKIE,
  DEVICE_COOKIE,
  REFRESH_COOKIE,
  apiUrl,
  cookieBase,
  maxAgeUntil,
  readAuthSuccess,
  readUserBody,
} from "./auth-contract";

export {
  ACCESS_COOKIE,
  DEVICE_COOKIE,
  REFRESH_COOKIE,
  apiUrl,
  cookieBase,
  destinationFor,
  errorMessage,
  maxAgeUntil,
  readAuthSuccess,
  readUserBody,
} from "./auth-contract";

const recentRefresh = new Map<string, { at: number; success: AuthSuccess }>();
const refreshInFlight = new Map<string, Promise<AuthSuccess | null>>();

export function applySession(response: NextResponse, tokens: AuthTokens) {
  response.cookies.set(
    ACCESS_COOKIE,
    tokens.accessToken,
    cookieBase(maxAgeUntil(tokens.accessExpiresAt)),
  );
  response.cookies.set(
    REFRESH_COOKIE,
    tokens.refreshToken,
    cookieBase(maxAgeUntil(tokens.refreshExpiresAt)),
  );
  response.cookies.set(
    DEVICE_COOKIE,
    tokens.deviceId,
    cookieBase(maxAgeUntil(tokens.refreshExpiresAt)),
  );
}

export async function refreshFromCookie(): Promise<AuthSuccess | null> {
  const refresh = (await cookies()).get(REFRESH_COOKIE)?.value;
  if (!refresh) {
    return null;
  }
  const cached = recentRefresh.get(refresh);
  if (cached && Date.now() - cached.at < 15_000) {
    return cached.success;
  }
  const existing = refreshInFlight.get(refresh);
  if (existing) {
    return existing;
  }
  const pending = requestRefresh(refresh).finally(() => {
    refreshInFlight.delete(refresh);
  });
  refreshInFlight.set(refresh, pending);
  return pending;
}

async function requestRefresh(refresh: string): Promise<AuthSuccess | null> {
  try {
    const upstream = await fetch(`${apiUrl()}/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: refresh }),
      cache: "no-store",
    });
    const body: unknown = await upstream.json().catch(() => null);
    const success = readAuthSuccess(body);
    if (!upstream.ok || !success) {
      return null;
    }
    const now = Date.now();
    for (const [key, value] of recentRefresh) {
      if (now - value.at > 15_000) {
        recentRefresh.delete(key);
      }
    }
    recentRefresh.set(refresh, { at: now, success });
    return success;
  } catch {
    return null;
  }
}

export async function authorizedFetch(
  url: string,
  init: RequestInit,
): Promise<{ response: Response | null; tokens: AuthTokens | null }> {
  let tokens: AuthTokens | null = null;
  let access = (await cookies()).get(ACCESS_COOKIE)?.value ?? null;
  if (!access) {
    const renewed = await refreshFromCookie();
    if (!renewed) {
      return {
        response: Response.json(
          { error: { message: "يلزم تسجيل الدخول" } },
          { status: 401 },
        ),
        tokens: null,
      };
    }
    tokens = renewed.tokens;
    access = renewed.tokens.accessToken;
  }
  const first = await fetch(url, withAccess(init, access)).catch(() => null);
  if (!first) {
    return { response: null, tokens };
  }
  if (first.status !== 401 || tokens) {
    return { response: first, tokens };
  }
  const renewed = await refreshFromCookie();
  if (!renewed) {
    return { response: first, tokens: null };
  }
  const retried = await fetch(
    url,
    withAccess(init, renewed.tokens.accessToken),
  ).catch(() => null);
  return { response: retried, tokens: renewed.tokens };
}

function withAccess(init: RequestInit, access: string): RequestInit {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${access}`);
  return { ...init, headers, cache: "no-store" };
}

export async function readUser(): Promise<AuthUser | null> {
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!access) {
    return null;
  }
  try {
    const response = await fetch(`${apiUrl()}/auth/me`, {
      headers: { authorization: `Bearer ${access}` },
      cache: "no-store",
    });
    if (!response.ok) {
      return null;
    }
    const body: unknown = await response.json();
    if (!body || typeof body !== "object" || !("user" in body)) {
      return null;
    }
    return readUserBody(body.user);
  } catch {
    return null;
  }
}
