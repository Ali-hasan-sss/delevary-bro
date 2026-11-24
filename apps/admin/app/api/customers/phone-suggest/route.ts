import { NextResponse } from "next/server";
import {
  apiUrl,
  applySession,
  authorizedFetch,
  errorMessage,
} from "../../../../lib/session";

export async function GET(request: Request) {
  const phone = new URL(request.url).searchParams.get("phone") ?? "";
  const result = await authorizedFetch(
    `${apiUrl()}/customers/phone-suggest?phone=${encodeURIComponent(phone)}`,
    { method: "GET" },
  );
  if (!result.response) {
    const unavailable = NextResponse.json(
      { error: { message: "تعذر الاتصال بالخادم" } },
      { status: 503 },
    );
    if (result.tokens) {
      applySession(unavailable, result.tokens);
    }
    return unavailable;
  }
  const body: unknown = await result.response.json().catch(() => null);
  const response = result.response.ok
    ? NextResponse.json(body)
    : NextResponse.json(
        { error: { message: errorMessage(body) } },
        { status: result.response.status },
      );
  if (result.tokens) {
    applySession(response, result.tokens);
  }
  return response;
}
