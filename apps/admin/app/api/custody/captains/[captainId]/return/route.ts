import { proxyJson } from "../../../../../../lib/proxy";
import { apiUrl } from "../../../../../../lib/auth-contract";

export async function POST(
  request: Request,
  context: { params: Promise<{ captainId: string }> },
) {
  const { captainId } = await context.params;
  const raw = await request.text();
  let payload: Record<string, unknown> = {};
  if (raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      payload = {};
    }
  }
  return proxyJson(
    `${apiUrl()}/custody/return`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, captainId }),
    },
    201,
  );
}
