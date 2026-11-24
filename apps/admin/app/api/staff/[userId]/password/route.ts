import { NextResponse } from "next/server";
import {
  apiUrl,
  applySession,
  authorizedFetch,
  errorMessage,
} from "../../../../../lib/session";

export async function POST(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const { userId } = await context.params;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: "تحقق من البيانات المدخلة" } },
      { status: 400 },
    );
  }
  const result = await authorizedFetch(`${apiUrl()}/staff/${userId}/password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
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
  const response =
    result.response.status === 204
      ? new NextResponse(null, { status: 204 })
      : NextResponse.json(
          {
            error: {
              message: errorMessage(
                await result.response.json().catch(() => null),
              ),
            },
          },
          { status: result.response.status || 400 },
        );
  if (result.tokens) {
    applySession(response, result.tokens);
  }
  return response;
}
