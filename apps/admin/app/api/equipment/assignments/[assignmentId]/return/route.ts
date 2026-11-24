import { proxyJson } from "../../../../../../lib/proxy";
import { apiUrl } from "../../../../../../lib/auth-contract";

export async function POST(
  request: Request,
  context: { params: Promise<{ assignmentId: string }> },
) {
  const { assignmentId } = await context.params;
  const body = await request.text();
  return proxyJson(
    `${apiUrl()}/equipment/assignments/${assignmentId}/return`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    },
  );
}
