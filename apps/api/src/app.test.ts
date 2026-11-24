import { createServer } from "node:http";
import request from "supertest";
import { io as ioClient } from "socket.io-client";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createLogger } from "./lib/logger.js";
import { attachRealtime } from "./realtime/socket.js";

const logger = createLogger("silent");

describe("http", () => {
  it("reports a healthy database", async () => {
    const app = createApp({ logger, checkDatabase: async () => undefined });
    const response = await request(app)
      .get("/health")
      .set("x-request-id", "test-request");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: "ok",
      database: "up",
      service: "api",
    });
    expect(response.headers["x-request-id"]).toBe("test-request");
  });

  it("reports a database outage without leaking the driver error", async () => {
    const app = createApp({
      logger,
      checkDatabase: async () => {
        throw new Error("password=delivery host=localhost");
      },
    });
    const response = await request(app).get("/health");
    expect(response.status).toBe(503);
    expect(response.body.database).toBe("down");
    expect(JSON.stringify(response.body)).not.toContain("password");
  });

  it("hides unexpected failures", async () => {
    const app = createApp({
      logger,
      checkDatabase: async () => undefined,
      exposeTestRoutes: true,
    });
    const response = await request(app).get("/__test/boom");
    expect(response.status).toBe(500);
    expect(response.body.error.message).toBe("حدث خطأ داخلي");
    expect(JSON.stringify(response.body)).not.toContain("hunter2");
  });

  it("returns not found for unknown routes", async () => {
    const app = createApp({ logger, checkDatabase: async () => undefined });
    const response = await request(app).get("/missing");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("not_found");
  });
});

describe("realtime", () => {
  it("rejects unauthenticated sockets", async () => {
    const app = createApp({ logger, checkDatabase: async () => undefined });
    const server = createServer(app);
    const io = attachRealtime(
      server,
      ["http://localhost:3000"],
      async () => null,
    );
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("missing port");
    }
    const client = ioClient(`http://127.0.0.1:${address.port}`, {
      transports: ["websocket"],
      reconnection: false,
      timeout: 2000,
    });
    try {
      const message = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("socket timeout")),
          3000,
        );
        client.on("connect_error", (error: Error) => {
          clearTimeout(timer);
          resolve(error.message);
        });
        client.on("connect", () => {
          clearTimeout(timer);
          reject(new Error("socket connected"));
        });
      });
      expect(message).toContain("unauthorized");
    } finally {
      client.close();
      io.close();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});
