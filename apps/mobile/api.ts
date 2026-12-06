import {
  apiRequestHeaders,
  apiUrl,
  peekSession,
  rotate,
  type Session,
} from "./session";

function withToken(init: RequestInit, token: string): RequestInit {
  const headers = appRequestHeaders(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  return { ...init, headers };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function devLog(message: string): void {
  if (__DEV__) {
    console.log(`[delivery] ${message}`);
  }
}

export async function apiFetch(
  session: Session,
  path: string,
  init: RequestInit,
  onSession: (session: Session) => void,
): Promise<Response | null> {
  const method = init.method ?? "GET";
  const url = `${apiUrl()}${path}`;
  devLog(`${method} ${url}`);
  const started = Date.now();
  const first = await fetch(url, withToken(init, session.accessToken)).catch(
    (error: unknown) => {
      devLog(`${method} ${url} فشل الاتصال: ${errorText(error)}`);
      return null;
    },
  );
  if (first) {
    devLog(`${method} ${url} ${first.status} خلال ${Date.now() - started}ms`);
  }
  if (!first || first.status !== 401) {
    return first;
  }
  const renewed = await rotate(session.refreshToken);
  if (renewed.status !== "ok") {
    devLog(`${method} ${url} تعذر تجديد الجلسة`);
    return first;
  }
  onSession(renewed.session);
  devLog(`${method} ${url} إعادة بعد تجديد الجلسة`);
  const second = await fetch(
    url,
    withToken(init, renewed.session.accessToken),
  ).catch((error: unknown) => {
    devLog(`${method} ${url} فشل الاتصال: ${errorText(error)}`);
    return null;
  });
  if (second) {
    devLog(`${method} ${url} ${second.status} خلال ${Date.now() - started}ms`);
  }
  return second;
}
