import { NextResponse } from "next/server";
import {
  apiUrl,
  applySession,
  authorizedFetch,
  errorMessage,
} from "../../../../lib/session";

async function forward(
  userId: string,
  method: "PATCH" | "DELETE",
  payload?: unknown,
) {
  const result = await authorizedFetch(`${apiUrl()}/staff/${userId}`, {
    method,
    headers: payload ? { "content-type": "application/json" } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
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
      : await jsonFrom(result.response);
  if (result.tokens) {
    applySession(response, result.tokens);
  }
  return response;
}

async function jsonFrom(upstream: Response) {
  const body: unknown = await upstream.json().catch(() => null);
  if (!upstream.ok) {
    return NextResponse.json(
      { error: { message: errorMessage(body) } },
      { status: upstream.status },
    );
  }
  return NextResponse.json(body);
}

export async function PATCH(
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
  return forward(userId, "PATCH", payload);
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const { userId } = await context.params;
  return forward(userId, "DELETE");
}
