import { proxyJson } from "../../../../../lib/proxy";
import { apiUrl } from "../../../../../lib/session";

type Context = { params: Promise<{ captainId: string }> };

export async function POST(_request: Request, context: Context) {
  const { captainId } = await context.params;
  return proxyJson(`${apiUrl()}/captains/${captainId}/suspend`, {
    method: "POST",
  });
}
