import { proxyJson } from "../../../../../lib/proxy";
import { apiUrl } from "../../../../../lib/auth-contract";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ movementId: string }> },
) {
  const { movementId } = await context.params;
  const body = await request.text();
  return proxyJson(`${apiUrl()}/custody/movements/${movementId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body,
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ movementId: string }> },
) {
  const { movementId } = await context.params;
  return proxyJson(`${apiUrl()}/custody/movements/${movementId}`, {
    method: "DELETE",
  });
}
