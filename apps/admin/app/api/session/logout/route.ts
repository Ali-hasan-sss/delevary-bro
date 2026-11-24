import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  apiUrl,
  cookieBase,
  refreshFromCookie,
} from "../../../../lib/session";

export async function POST(request: Request) {
  let access = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!access) {
    access = (await refreshFromCookie())?.tokens.accessToken;
  }
  if (access) {
    const loggedOut = await fetch(`${apiUrl()}/auth/logout`, {
      method: "POST",
      headers: { authorization: `Bearer ${access}` },
      cache: "no-store",
    }).catch(() => null);
    if (loggedOut?.status === 401) {
      const renewed = await refreshFromCookie();
      if (renewed) {
        await fetch(`${apiUrl()}/auth/logout`, {
          method: "POST",
          headers: { authorization: `Bearer ${renewed.tokens.accessToken}` },
          cache: "no-store",
        }).catch(() => undefined);
      }
    }
  }
  const response = NextResponse.redirect(new URL("/login", request.url), 303);
  response.cookies.set(ACCESS_COOKIE, "", cookieBase(0));
  response.cookies.set(REFRESH_COOKIE, "", cookieBase(0));
  return response;
}
