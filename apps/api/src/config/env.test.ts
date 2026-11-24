import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

const valid = {
  NODE_ENV: "test",
  PORT: "4000",
  DATABASE_URL: "postgresql://delivery:delivery@localhost:5432/delivery",
  LOG_LEVEL: "silent",
  CORS_ORIGINS: "http://localhost:3000",
  AUTH_SECRET: "test-only-auth-secret-with-32-chars",
};

describe("loadEnv", () => {
  it("parses a local configuration", () => {
    const env = loadEnv(valid);
    expect(env.PORT).toBe(4000);
    expect(env.corsOrigins).toEqual(["http://localhost:3000"]);
  });

  it("reports missing values without echoing them", () => {
    expect(() =>
      loadEnv({
        DATABASE_URL: "not-a-database",
        AUTH_SECRET: valid.AUTH_SECRET,
      }),
    ).toThrow(/DATABASE_URL: invalid/);
    try {
      loadEnv({
        DATABASE_URL: "super-secret-value",
        AUTH_SECRET: valid.AUTH_SECRET,
      });
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain("super-secret-value");
    }
  });
});
