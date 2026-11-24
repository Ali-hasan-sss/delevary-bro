import { proxyJson } from "../../../../lib/proxy";
import { apiUrl } from "../../../../lib/auth-contract";

export async function POST(request: Request) {
  const body = await request.text();
  return proxyJson(
    `${apiUrl()}/equipment/assign`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    },
    201,
  );
}
