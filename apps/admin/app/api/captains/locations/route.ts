import { proxyJson } from "../../../../lib/proxy";
import { apiUrl } from "../../../../lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const response = await proxyJson(`${apiUrl()}/captains/locations`, {
    method: "GET",
    cache: "no-store",
    headers: { "cache-control": "no-store" },
  });
  response.headers.set("cache-control", "no-store");
  return response;
}
