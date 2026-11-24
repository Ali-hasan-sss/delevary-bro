import { NextResponse } from "next/server";
import {
  apiUrl,
  applySession,
  authorizedFetch,
  errorMessage,
} from "../../../../lib/session";

type Params = { params: Promise<{ customerId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { customerId } = await params;
  const result = await authorizedFetch(
    `${apiUrl()}/customers/${customerId}`,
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

export async function PATCH(request: Request, { params }: Params) {
  const { customerId } = await params;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: "تحقق من البيانات المدخلة" } },
      { status: 400 },
    );
  }
  const result = await authorizedFetch(
    `${apiUrl()}/customers/${customerId}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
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

export async function DELETE(_request: Request, { params }: Params) {
  const { customerId } = await params;
  const result = await authorizedFetch(
    `${apiUrl()}/customers/${customerId}`,
    { method: "DELETE" },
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
