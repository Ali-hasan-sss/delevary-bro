import { proxyJson } from "../../../../lib/proxy";
import { apiUrl } from "../../../../lib/auth-contract";

export async function GET(request: Request) {
  const url = new URL(request.url);
  return proxyJson(`${apiUrl()}/equipment/items${url.search}`, {
    method: "GET",
  });
}

export async function POST(request: Request) {
  const body = await request.text();
  return proxyJson(
    `${apiUrl()}/equipment/items`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    },
    201,
  );
}
