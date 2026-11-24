import { NextResponse } from "next/server";
import { applySession, authorizedFetch, errorMessage } from "./session";

export async function proxyJson(
  url: string,
  init: RequestInit,
  okStatus = 200,
): Promise<NextResponse> {
  const result = await authorizedFetch(url, init);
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
    ? NextResponse.json(body, { status: okStatus })
    : NextResponse.json(
        { error: { message: errorMessage(body) } },
        { status: result.response.status },
      );
  if (result.tokens) {
    applySession(response, result.tokens);
  }
  return response;
}
