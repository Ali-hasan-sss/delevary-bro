import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createLogger } from "./lib/logger.js";

const logger = createLogger("silent");

describe("openapi", () => {
  const app = createApp({ logger, checkDatabase: async () => undefined });

  it("publishes a spec for the completed endpoints only", async () => {
    const response = await request(app).get("/docs/openapi.json");
    expect(response.status).toBe(200);
    const paths = response.body.paths as Record<
      string,
      Record<string, unknown>
    >;
    expect(Object.keys(paths).sort()).toEqual([
      "/auth/login",
      "/auth/logout",
      "/auth/me",
      "/auth/password",
      "/auth/refresh",
      "/auth/security-events",
      "/captains",
      "/captains/me",
      "/captains/me/availability",
      "/captains/{captainId}",
      "/captains/{captainId}/limit",
      "/captains/{captainId}/resume",
      "/captains/{captainId}/suspend",
      "/health",
      "/orders",
      "/orders/available",
      "/orders/mine",
      "/orders/{orderId}",
      "/orders/{orderId}/assign",
      "/orders/{orderId}/cancel",
      "/orders/{orderId}/claim",
      "/orders/{orderId}/receipt",
      "/orders/{orderId}/release",
      "/orders/{orderId}/status",
      "/settings",
      "/staff",
      "/staff/roles",
      "/staff/{userId}",
      "/staff/{userId}/deactivate",
      "/staff/{userId}/password",
    ]);
    expect(paths["/auth/register"]).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toContain("passwordHash");
    for (const operations of Object.values(paths)) {
      for (const operation of Object.values(operations)) {
        expect(operation).toMatchObject({ summary: expect.any(String) });
      }
    }
  });

  it("serves the Swagger UI", async () => {
    const response = await request(app).get("/docs/");
    expect(response.status).toBe(200);
    expect(response.text).toContain("DELIVERY BRO API");
  });
});
