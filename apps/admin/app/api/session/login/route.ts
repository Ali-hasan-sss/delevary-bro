import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  ACCESS_COOKIE,
  DEVICE_COOKIE,
  REFRESH_COOKIE,
  apiUrl,
  cookieBase,
  errorMessage,
  maxAgeUntil,
  readAuthSuccess,
} from "../../../../lib/session";

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "validation_error",
          message: "تحقق من البيانات المدخلة",
        },
      },
      { status: 400 },
    );
  }
  const record =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : {};
  const deviceId = (await cookies()).get(DEVICE_COOKIE)?.value;
  let upstream: Response;
  try {
    upstream = await fetch(`${apiUrl()}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: record.phone,
        password: record.password,
        platform: "web",
        ...(deviceId ? { deviceId } : {}),
      }),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json(
      { error: { code: "unavailable", message: "تعذر الاتصال بالخادم" } },
      { status: 503 },
    );
  }
  const body: unknown = await upstream.json().catch(() => null);
  const success = readAuthSuccess(body);
  if (!upstream.ok || !success) {
    return NextResponse.json(
      { error: { message: errorMessage(body) } },
      { status: upstream.status || 401 },
    );
  }
  const response = NextResponse.json({ user: success.user });
  response.cookies.set(
    ACCESS_COOKIE,
    success.tokens.accessToken,
    cookieBase(maxAgeUntil(success.tokens.accessExpiresAt)),
  );
  response.cookies.set(
    REFRESH_COOKIE,
    success.tokens.refreshToken,
    cookieBase(maxAgeUntil(success.tokens.refreshExpiresAt)),
  );
  response.cookies.set(
    DEVICE_COOKIE,
    success.tokens.deviceId,
    cookieBase(maxAgeUntil(success.tokens.refreshExpiresAt)),
  );
  return response;
}
