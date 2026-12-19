import type { AuthTokens } from "@delivery/shared";
import { NextResponse } from "next/server";
import {
  apiUrl,
  applySession,
  authorizedFetch,
  errorMessage,
} from "../../../../lib/session";

type Params = { params: Promise<{ storeId: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const { storeId } = await params;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: "تحقق من البيانات المدخلة" } },
      { status: 400 },
    );
  }
  const result = await authorizedFetch(`${apiUrl()}/stores/${storeId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return proxyJson(result);
}

export async function DELETE(_request: Request, { params }: Params) {
  const { storeId } = await params;
  const result = await authorizedFetch(`${apiUrl()}/stores/${storeId}`, {
    method: "DELETE",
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
  if (result.response.status === 204) {
    const response = new NextResponse(null, { status: 204 });
    if (result.tokens) {
      applySession(response, result.tokens);
    }
    return response;
  }
  const body: unknown = await result.response.json().catch(() => null);
  const response = NextResponse.json(
    { error: { message: errorMessage(body) } },
    { status: result.response.status },
  );
  if (result.tokens) {
    applySession(response, result.tokens);
  }
  return response;
}

async function proxyJson(result: {
  response: Response | null;
  tokens: AuthTokens | null;
}) {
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
