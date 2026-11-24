import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export type AccessClaims = {
  sub: string;
  sid: string;
};

function encode(value: string): string {
  return Buffer.from(value).toString("base64url");
}

function sign(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

export function newRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

export function signAccessToken(
  claims: AccessClaims,
  secret: string,
  ttlSeconds: number,
  nowMs = Date.now(),
): string {
  const header = encode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const issued = Math.floor(nowMs / 1000);
  const payload = encode(
    JSON.stringify({
      sub: claims.sub,
      sid: claims.sid,
      iat: issued,
      exp: issued + ttlSeconds,
    }),
  );
  const data = `${header}.${payload}`;
  return `${data}.${sign(data, secret)}`;
}

export function readAccessToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): AccessClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) {
    return null;
  }
  const expected = sign(`${header}.${payload}`, secret);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    return null;
  }
  try {
    const headerJson: unknown = JSON.parse(
      Buffer.from(header, "base64url").toString("utf8"),
    );
    if (
      !headerJson ||
      typeof headerJson !== "object" ||
      !("alg" in headerJson) ||
      headerJson.alg !== "HS256"
    ) {
      return null;
    }
    const body: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (!body || typeof body !== "object") {
      return null;
    }
    const record = body as Record<string, unknown>;
    if (typeof record.sub !== "string" || typeof record.sid !== "string") {
      return null;
    }
    if (typeof record.exp !== "number" || record.exp * 1000 <= nowMs) {
      return null;
    }
    return { sub: record.sub, sid: record.sid };
  } catch {
    return null;
  }
}
