import { proxyJson } from "../../../../lib/proxy";
import { apiUrl } from "../../../../lib/session";

export async function PATCH(request: Request, context: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await context.params;
  const body = await request.text();
  return proxyJson(`${apiUrl()}/orders/${orderId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body,
  });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await context.params;
  return proxyJson(`${apiUrl()}/orders/${orderId}`, { method: "GET" });
}
