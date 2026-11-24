import { proxyJson } from "../../../../../lib/proxy";
import { apiUrl } from "../../../../../lib/auth-contract";

export async function GET(
  _request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const { userId } = await context.params;
  return proxyJson(`${apiUrl()}/equipment/holders/${userId}`, {
    method: "GET",
  });
}
