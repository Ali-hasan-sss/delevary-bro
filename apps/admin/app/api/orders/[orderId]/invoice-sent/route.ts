import { proxyJson } from "../../../../../lib/proxy";
import { apiUrl } from "../../../../../lib/session";

export async function POST(
  _request: Request,
  context: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await context.params;
  return proxyJson(`${apiUrl()}/orders/${orderId}/invoice-sent`, {
    method: "POST",
  });
}
