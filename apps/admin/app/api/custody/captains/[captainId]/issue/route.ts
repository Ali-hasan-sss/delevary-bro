import { proxyJson } from "../../../../../../lib/proxy";
import { apiUrl } from "../../../../../../lib/auth-contract";

export async function POST(
  request: Request,
  context: { params: Promise<{ captainId: string }> },
) {
  const { captainId } = await context.params;
  const body = await request.text();
  return proxyJson(`${apiUrl()}/custody/captains/${captainId}/issue`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}
