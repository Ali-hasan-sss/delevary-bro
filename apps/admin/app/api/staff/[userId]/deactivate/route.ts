import { NextResponse } from "next/server";
import {
  apiUrl,
  applySession,
  authorizedFetch,
} from "../../../../../lib/session";

export async function POST(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const { userId } = await context.params;
  const result = await authorizedFetch(
    `${apiUrl()}/staff/${userId}/deactivate`,
    { method: "POST" },
  );
  if (!result.response) {
    const response = NextResponse.redirect(new URL("/staff", request.url), 303);
    if (result.tokens) {
      applySession(response, result.tokens);
    }
    return response;
  }
  if (result.response.status === 401) {
    return NextResponse.redirect(new URL("/login", request.url), 303);
  }
  const response = NextResponse.redirect(new URL("/staff", request.url), 303);
  if (result.tokens) {
    applySession(response, result.tokens);
  }
  return response;
}
