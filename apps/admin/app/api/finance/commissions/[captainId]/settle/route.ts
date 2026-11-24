import { apiUrl } from "../../../../../../lib/auth-contract";
import { proxyJson } from "../../../../../../lib/proxy";

type Params = { params: Promise<{ captainId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { captainId } = await params;
  let payload: unknown = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }
  return proxyJson(
    `${apiUrl()}/finance/commissions/${captainId}/settle`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
    201,
  );
}
