import { describe, expect, it } from "vitest";
import { readAccessToken, signAccessToken } from "./tokens.js";

const secret = "test-only-auth-secret-with-32-chars";

describe("access tokens", () => {
  it("round-trips a signed token", () => {
    const token = signAccessToken(
      { sub: "user-1", sid: "session-1" },
      secret,
      60,
      1_700_000_000_000,
    );
    expect(readAccessToken(token, secret, 1_700_000_000_000)).toEqual({
      sub: "user-1",
      sid: "session-1",
    });
  });

  it("rejects a tampered token and an expired token", () => {
    const token = signAccessToken(
      { sub: "user-1", sid: "session-1" },
      secret,
      60,
      1_700_000_000_000,
    );
    const [header, payload, signature] = token.split(".");
    expect(
      readAccessToken(`${header}.${payload}.x${signature}`, secret),
    ).toBeNull();
    expect(
      readAccessToken(token, secret, 1_700_000_000_000 + 61_000),
    ).toBeNull();
    expect(
      readAccessToken(
        token,
        "another-secret-that-is-long-enough",
        1_700_000_000_000,
      ),
    ).toBeNull();
  });
});
