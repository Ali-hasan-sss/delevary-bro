import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { io as ioClient, type Socket } from "socket.io-client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createLogger } from "../lib/logger.js";
import { createPrismaClient } from "../lib/prisma.js";
import { attachRealtime, disconnectSessions } from "../realtime/socket.js";
import { hashPassword } from "./passwords.js";
import { createAuthService, type AuthService } from "./service.js";

for (const candidate of [
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env"),
]) {
  if (!process.env.DATABASE_URL && existsSync(candidate)) {
    process.loadEnvFile(candidate);
  }
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required for authentication tests");
}

const run = randomBytes(3).toString("hex");
const account = (suffix: string) => `phase4.${run}.${suffix}`;
const phoneOf = (suffix: string) => {
  const serial = BigInt(`0x${run}`).toString(10).padStart(7, "0").slice(-7);
  const index = ["admin", "captain", "suspended", "deactivated", "locked"].indexOf(suffix);
  return `099${serial}${index >= 0 ? index + 1 : 9}`;
};
const logger = createLogger("silent");
const secret = "phase4-auth-test-secret-32-characters";
const password = "Phase4-Test-Pass-1";
const prisma = createPrismaClient();
const revoked: string[] = [];
const auth: AuthService = createAuthService({
  prisma,
  secret,
  accessTtlSeconds: 900,
  refreshTtlSeconds: 60 * 60,
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
  onSessionsRevoked(sessionIds) {
    revoked.push(...sessionIds);
  },
});
const app = createApp({
  logger,
  checkDatabase: async () => undefined,
  auth,
});

const users: Record<
  "admin" | "captain" | "suspended" | "deactivated" | "locked",
  string
> = {
  admin: "",
  captain: "",
  suspended: "",
  deactivated: "",
  locked: "",
};

async function cleanup(): Promise<void> {
  const ids = Object.values(users).filter((id) => id.length > 0);
  if (ids.length === 0) {
    return;
  }
  await prisma.session.updateMany({
    where: { userId: { in: ids } },
    data: { replacedBySessionId: null },
  });
  await prisma.session.deleteMany({ where: { userId: { in: ids } } });
  await prisma.device.deleteMany({ where: { userId: { in: ids } } });
}

beforeAll(async () => {
  const passwordHash = await hashPassword(password);
  const roles = await prisma.role.findMany({
    where: { key: { in: ["ADMIN", "CAPTAIN"] } },
  });
  const roleId = (key: string) => {
    const role = roles.find((item) => item.key === key);
    if (!role) {
      throw new Error(`missing seeded role ${key}`);
    }
    return role.id;
  };
  const specs = [
    ["admin", "ADMIN", "ACTIVE"],
    ["captain", "CAPTAIN", "ACTIVE"],
    ["suspended", "CAPTAIN", "SUSPENDED"],
    ["deactivated", "CAPTAIN", "DEACTIVATED"],
    ["locked", "ADMIN", "ACTIVE"],
  ] as const;
  for (const [name, role, status] of specs) {
    const created = await prisma.user.create({
      data: {
        username: account(name),
        phone: phoneOf(name),
        displayName: `مرحلة 4 ${name}`,
        passwordHash,
        status,
        roleLinks: { create: { roleId: roleId(role) } },
      },
    });
    users[name] = created.id;
  }
}, 60_000);

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

function login(phone: string, attempt = password, ip = "203.0.113.10") {
  return request(app)
    .post("/auth/login")
    .set("x-forwarded-for", ip)
    .send({ phone, password: attempt, platform: "web" });
}

describe("authentication", () => {
  it("logs in with the correct password and does not return the hash", async () => {
    const response = await login(phoneOf("admin"));
    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({
      username: account("admin"),
      roles: ["ADMIN"],
    });
    expect(response.body.user.permissions).toContain("staff.create");
    expect(response.body.tokens.accessToken).toEqual(expect.any(String));
    expect(response.body.tokens.refreshToken).toEqual(expect.any(String));
    expect(JSON.stringify(response.body)).not.toContain("passwordHash");
    expect(JSON.stringify(response.body)).not.toContain(password);
  });

  it("uses the same message for a wrong password and an unknown account", async () => {
    const wrong = await login(
      phoneOf("admin"),
      "wrong-password-1",
      "203.0.113.11",
    );
    const missing = await login(phoneOf("missing"), password, "203.0.113.12");
    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(wrong.body.error.code).toBe("invalid_credentials");
    expect(missing.body.error.code).toBe(wrong.body.error.code);
    expect(missing.body.error.message).toBe(wrong.body.error.message);
    expect(JSON.stringify(wrong.body)).not.toContain(password);
  });

  it("rejects a suspended account and a deactivated account", async () => {
    const suspended = await login(phoneOf("suspended"));
    const deactivated = await login(phoneOf("deactivated"));
    expect(suspended.status).toBe(403);
    expect(deactivated.status).toBe(403);
    expect(suspended.body.error.code).toBe("account_unavailable");
    expect(deactivated.body.error.code).toBe("account_unavailable");
    expect(suspended.body.tokens).toBeUndefined();
  });

  it("revokes the session on logout and rejects the old refresh token", async () => {
    const signedIn = await login(phoneOf("captain"), password, "203.0.113.20");
    expect(signedIn.status).toBe(200);
    const access = signedIn.body.tokens.accessToken as string;
    const refresh = signedIn.body.tokens.refreshToken as string;
    const me = await request(app)
      .get("/auth/me")
      .set("authorization", `Bearer ${access}`);
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(users.captain);

    const loggedOut = await request(app)
      .post("/auth/logout")
      .set("authorization", `Bearer ${access}`);
    expect(loggedOut.status).toBe(204);

    const after = await request(app)
      .get("/auth/me")
      .set("authorization", `Bearer ${access}`);
    expect(after.status).toBe(401);
    expect(after.body.error.code).toBe("unauthenticated");

    const refreshed = await request(app)
      .post("/auth/refresh")
      .send({ refreshToken: refresh });
    expect(refreshed.status).toBe(401);
    expect(refreshed.body.error.code).toBe("session_expired");
  });

  it("rotates refresh tokens and revokes the family when an old token is reused", async () => {
    const signedIn = await login(phoneOf("admin"), password, "203.0.113.21");
    const first = signedIn.body.tokens.refreshToken as string;
    const rotated = await request(app)
      .post("/auth/refresh")
      .send({ refreshToken: first });
    expect(rotated.status).toBe(200);
    const second = rotated.body.tokens.refreshToken as string;
    expect(second).not.toBe(first);

    const reused = await request(app)
      .post("/auth/refresh")
      .send({ refreshToken: first });
    expect(reused.status).toBe(401);

    const afterReuse = await request(app)
      .post("/auth/refresh")
      .send({ refreshToken: second });
    expect(afterReuse.status).toBe(401);
    expect(afterReuse.body.error.code).toBe("session_expired");
  });

  it("lets the signed-in user update name and phone", async () => {
    const signedIn = await login(phoneOf("admin"));
    const access = signedIn.body.tokens.accessToken as string;
    const originalName = signedIn.body.user.displayName as string;
    const nextPhone = `098${phoneOf("admin").slice(3)}`;
    try {
      const updated = await request(app)
        .patch("/auth/profile")
        .set("authorization", `Bearer ${access}`)
        .send({ displayName: "مدير الاختبار", phone: nextPhone });
      expect(updated.status).toBe(200);
      expect(updated.body.profile.displayName).toBe("مدير الاختبار");
      expect(updated.body.profile.phone).toBe(nextPhone);
      const me = await request(app)
        .get("/auth/me")
        .set("authorization", `Bearer ${access}`);
      expect(me.body.user.displayName).toBe("مدير الاختبار");
      const conflict = await request(app)
        .patch("/auth/profile")
        .set("authorization", `Bearer ${access}`)
        .send({ displayName: "مدير الاختبار", phone: phoneOf("captain") });
      expect(conflict.status).toBe(409);
      expect(conflict.body.error.code).toBe("phone_taken");
    } finally {
      await request(app)
        .patch("/auth/profile")
        .set("authorization", `Bearer ${access}`)
        .send({ displayName: originalName, phone: phoneOf("admin") });
    }
  });

  it("blocks a protected route without a session", async () => {
    const response = await request(app).get("/auth/me");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("unauthenticated");
  });

  it("has no public registration route", async () => {
    for (const path of ["/auth/register", "/auth/signup", "/signup"]) {
      const response = await request(app)
        .post(path)
        .send({
          username: account("public"),
          password,
          platform: "web",
        });
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("not_found");
    }
    const created = await prisma.user.findUnique({
      where: { username: account("public") },
    });
    expect(created).toBeNull();
  });

  it("does not let a captain bypass an admin permission, even with a spoofed role header", async () => {
    const captain = await login(phoneOf("captain"), password, "203.0.113.30");
    const admin = await login(phoneOf("admin"), password, "203.0.113.31");
    expect(captain.body.user.permissions).not.toContain("audit.read");
    expect(admin.body.user.permissions).toContain("audit.read");

    const denied = await request(app)
      .get("/auth/security-events")
      .set(
        "authorization",
        `Bearer ${captain.body.tokens.accessToken as string}`,
      )
      .set("x-role", "ADMIN");
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("forbidden");

    const allowed = await request(app)
      .get("/auth/security-events")
      .set(
        "authorization",
        `Bearer ${admin.body.tokens.accessToken as string}`,
      );
    expect(allowed.status).toBe(200);
    expect(allowed.body.events.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(allowed.body);
    expect(serialized).not.toContain(password);
    expect(serialized).not.toContain("passwordHash");
  });

  it("rate-limits repeated login attempts", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await login(
        phoneOf("locked"),
        "wrong-password-1",
        "203.0.113.40",
      );
      expect(failed.status).toBe(401);
    }
    const blocked = await login(phoneOf("locked"), password, "203.0.113.40");
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("rate_limited");
  });

  it("rejects an unauthenticated socket and a revoked session", async () => {
    const signedIn = await login(phoneOf("captain"), password, "203.0.113.50");
    const token = signedIn.body.tokens.accessToken as string;
    const server = createServer(app);
    const io = attachRealtime(
      server,
      ["http://localhost:3000"],
      async (value) => {
        const principal = await auth.authenticate(value);
        return principal
          ? { userId: principal.user.id, sessionId: principal.sessionId }
          : null;
      },
    );
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("missing port");
    }
    const url = `http://127.0.0.1:${address.port}`;
    const anonymous = ioClient(url, {
      transports: ["websocket"],
      reconnection: false,
      timeout: 2000,
    });
    const authed = ioClient(url, {
      transports: ["websocket"],
      reconnection: false,
      timeout: 2000,
      auth: { token },
    });
    try {
      await expect(connectError(anonymous)).resolves.toContain("unauthorized");
      await expect(connected(authed)).resolves.toBe(true);
      await request(app)
        .post("/auth/logout")
        .set("authorization", `Bearer ${token}`);
      disconnectSessions(io, revoked);
      const again = ioClient(url, {
        transports: ["websocket"],
        reconnection: false,
        timeout: 2000,
        auth: { token },
      });
      try {
        await expect(connectError(again)).resolves.toContain("unauthorized");
      } finally {
        again.close();
      }
    } finally {
      anonymous.close();
      authed.close();
      io.close();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});

function connectError(socket: Socket): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("socket timeout")), 4000);
    socket.on("connect_error", (error: Error) => {
      clearTimeout(timer);
      resolve(error.message);
    });
    socket.on("connect", () => {
      clearTimeout(timer);
      reject(new Error("socket connected"));
    });
  });
}

function connected(socket: Socket): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("socket timeout")), 4000);
    socket.on("connect", () => {
      clearTimeout(timer);
      resolve(true);
    });
    socket.on("connect_error", (error: Error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}
