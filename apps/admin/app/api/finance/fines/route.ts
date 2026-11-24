import { apiUrl } from "../../../../lib/auth-contract";
import { proxyJson } from "../../../../lib/proxy";

export async function GET(request: Request) {
  const url = new URL(request.url);
  return proxyJson(
    `${apiUrl()}/finance/fines${url.search}`,
    { method: "GET" },
    200,
  );
}

export async function POST(request: Request) {
  let payload: unknown = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }
  return proxyJson(
    `${apiUrl()}/finance/fines`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
    201,
  );
}
