import { NextResponse } from "next/server";
import { proxyJson } from "../../../../lib/proxy";
import { apiUrl } from "../../../../lib/session";

export async function PATCH(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: "تحقق من البيانات المدخلة" } },
      { status: 400 },
    );
  }
  return proxyJson(`${apiUrl()}/settings/app-version`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}
