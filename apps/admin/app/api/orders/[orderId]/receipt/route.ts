import { NextResponse } from "next/server";
import { apiUrl, applySession, authorizedFetch } from "../../../../../lib/session";

export async function GET(
  _request: Request,
  context: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await context.params;
  const result = await authorizedFetch(`${apiUrl()}/orders/${orderId}/receipt`, {
    method: "GET",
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
  if (!result.response.ok) {
    const response = NextResponse.json(
      { error: { message: "تعذر عرض الفاتورة" } },
      { status: result.response.status },
    );
    if (result.tokens) {
      applySession(response, result.tokens);
    }
    return response;
  }
  const bytes = await result.response.arrayBuffer();
  const response = new NextResponse(bytes, {
    status: 200,
    headers: {
      "content-type":
        result.response.headers.get("content-type") ?? "application/octet-stream",
      "cache-control": "private, no-store",
    },
  });
  if (result.tokens) {
    applySession(response, result.tokens);
  }
  return response;
}
