import { NextResponse } from "next/server";
import { applySession, authorizedFetch, errorMessage } from "../../../../lib/session";
import { apiUrl } from "../../../../lib/session";

export const dynamic = "force-dynamic";

function withSession(
  response: NextResponse,
  tokens: Parameters<typeof applySession>[1] | null,
): NextResponse {
  if (tokens) {
    applySession(response, tokens);
  }
  return response;
}

export async function GET() {
  const result = await authorizedFetch(`${apiUrl()}/settings/app-releases`, {
    method: "GET",
  });
  if (!result.response) {
    return withSession(
      NextResponse.json(
        { error: { message: "تعذر الاتصال بالخادم" } },
        { status: 503 },
      ),
      result.tokens,
    );
  }
  const body: unknown = await result.response.json().catch(() => null);
  const response = result.response.ok
    ? NextResponse.json(body)
    : NextResponse.json(
        { error: { message: errorMessage(body) } },
        { status: result.response.status },
      );
  return withSession(response, result.tokens);
}

export async function POST(request: Request) {
  let incoming: FormData;
  try {
    incoming = await request.formData();
  } catch {
    return NextResponse.json(
      { error: { message: "تحقق من ملف التطبيق" } },
      { status: 400 },
    );
  }
  const outbound = new FormData();
  for (const [key, value] of incoming.entries()) {
    outbound.append(key, value);
  }
  const result = await authorizedFetch(`${apiUrl()}/settings/app-releases`, {
    method: "POST",
    body: outbound,
  });
  if (!result.response) {
    return withSession(
      NextResponse.json(
        { error: { message: "تعذر الاتصال بالخادم" } },
        { status: 503 },
      ),
      result.tokens,
    );
  }
  const body: unknown = await result.response.json().catch(() => null);
  const response = result.response.ok
    ? NextResponse.json(body, { status: result.response.status })
    : NextResponse.json(
        { error: { message: errorMessage(body) } },
        { status: result.response.status },
      );
  return withSession(response, result.tokens);
}
