import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  applySession,
  refreshFromCookie,
} from "../../../../lib/session";

export async function GET() {
  const jar = await cookies();
  let access = jar.get(ACCESS_COOKIE)?.value;
  const renewed = access ? null : await refreshFromCookie();
  if (!access && renewed) {
    access = renewed.tokens.accessToken;
  }
  if (!access) {
    return NextResponse.json(
      { error: { message: "يلزم تسجيل الدخول" } },
      { status: 401 },
    );
  }
  const response = NextResponse.json({ accessToken: access });
  if (renewed) {
    applySession(response, renewed.tokens);
  }
  return response;
}
