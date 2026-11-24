import { proxyJson } from "../../../../../lib/proxy";
import { apiUrl } from "../../../../../lib/auth-contract";

export async function GET(
  _request: Request,
  context: { params: Promise<{ captainId: string }> },
) {
  const { captainId } = await context.params;
  return proxyJson(`${apiUrl()}/custody/captains/${captainId}`, {
    method: "GET",
  });
}
