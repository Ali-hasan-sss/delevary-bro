import { NextResponse } from "next/server";
import { proxyJson } from "../../../../../lib/proxy";
import { apiUrl } from "../../../../../lib/session";

type Context = { params: Promise<{ captainId: string }> };

export async function PATCH(request: Request, context: Context) {
  const { captainId } = await context.params;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: "تحقق من البيانات المدخلة" } },
      { status: 400 },
    );
  }
  return proxyJson(`${apiUrl()}/captains/${captainId}/limit`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}
