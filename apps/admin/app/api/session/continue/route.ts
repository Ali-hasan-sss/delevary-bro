import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  apiUrl,
  applySession,
  cookieBase,
  readUserBody,
  refreshFromCookie,
} from "../../../../lib/session";

function safeNext(value: string | null): string {
  if (
    value === null ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.startsWith("/\\") ||
    value.startsWith("/api") ||
    value.startsWith("/login") ||
    value.includes("://")
  ) {
    return "/";
  }
  return value;
}

function clearSession(request: Request) {
  const response = NextResponse.redirect(new URL("/login", request.url));
  response.cookies.set(ACCESS_COOKIE, "", cookieBase(0));
  response.cookies.set(REFRESH_COOKIE, "", cookieBase(0));
  return response;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  const retried = url.searchParams.get("retried") === "1";
  const jar = await cookies();
  const access = jar.get(ACCESS_COOKIE)?.value;
  if (access) {
    try {
      const me = await fetch(`${apiUrl()}/auth/me`, {
        headers: { authorization: `Bearer ${access}` },
        cache: "no-store",
      });
      if (me.ok) {
        const body: unknown = await me.json();
        const user =
          body && typeof body === "object" && "user" in body
            ? readUserBody(body.user)
            : null;
        if (user) {
          return NextResponse.redirect(new URL(next, request.url));
        }
      }
    } catch {
      return clearSession(request);
    }
  }
  if (retried) {
    return clearSession(request);
  }
  const success = await refreshFromCookie();
  if (!success) {
    return clearSession(request);
  }
  const dest = new URL("/api/session/continue", request.url);
  dest.searchParams.set("next", next);
  dest.searchParams.set("retried", "1");
  const response = NextResponse.redirect(dest);
  applySession(response, success.tokens);
  return response;
}
