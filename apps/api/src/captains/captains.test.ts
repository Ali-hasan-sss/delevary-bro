import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthService } from "../auth/service.js";
import { hashPassword } from "../auth/passwords.js";
import { createApp } from "../app.js";
import { createCaptainsService } from "../captains/service.js";
import { createLogger } from "../lib/logger.js";
import { createSettingsService } from "../settings/service.js";
import { createPrismaClient } from "../lib/prisma.js";

for (const candidate of [
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env"),
]) {
  if (!process.env.DATABASE_URL && existsSync(candidate)) {
    process.loadEnvFile(candidate);
  }
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required for captain tests");
}

const run = randomBytes(3).toString("hex");
const name = (suffix: string) => `phase5.${run}.${suffix}`;
const phoneOf = (suffix: string) => {
  const serial = BigInt(`0x${run}`).toString(10).padStart(7, "0").slice(-7);
  const index = ["admin", "controller", "one", "two"].indexOf(suffix);
  return `097${serial}${index >= 0 ? index + 1 : 8}`;
};
const password = "Phase5-Pass-11";
const prisma = createPrismaClient();
const auth = createAuthService({
  prisma,
  secret: "phase5-test-auth-secret-32-characters",
  accessTtlSeconds: 900,
  refreshTtlSeconds: 3600,
});
const captains = createCaptainsService({ prisma });
const settings = createSettingsService({ prisma });
const app = createApp({
  logger: createLogger("silent"),
  checkDatabase: async () => undefined,
  auth,
  captains,
  settings,
});

const ids: string[] = [];
const profileIds: string[] = [];

async function token(suffix: string): Promise<string> {
  const response = await request(app)
    .post("/auth/login")
    .send({ phone: phoneOf(suffix), password, platform: "web" });
  expect(response.status).toBe(200);
  return response.body.tokens.accessToken as string;
}

beforeAll(async () => {
  const passwordHash = await hashPassword(password);
  const roles = await prisma.role.findMany({
    where: { key: { in: ["ADMIN", "CONTROLLER", "CAPTAIN"] } },
  });
  const roleId = (key: string) => {
    const role = roles.find((item) => item.key === key);
    if (!role) {
      throw new Error(`missing seeded role ${key}`);
    }
    return role.id;
  };
  const people = [
    ["admin", "ADMIN", null],
    ["controller", "CONTROLLER", null],
    ["one", "CAPTAIN", 1],
    ["two", "CAPTAIN", 4],
  ] as const;
  for (const [suffix, role, limit] of people) {
    const created = await prisma.user.create({
      data: {
        username: name(suffix),
        phone: phoneOf(suffix),
        displayName: suffix,
        passwordHash,
        status: "ACTIVE",
        roleLinks: { create: { roleId: roleId(role) } },
        ...(limit === null
          ? {}
          : {
              captainProfile: {
                create: { maxActiveOrders: limit, availability: "UNAVAILABLE" },
              },
            }),
      },
      include: { captainProfile: true },
    });
    ids.push(created.id);
    if (created.captainProfile) {
      profileIds.push(created.captainProfile.id);
    }
  }
});

afterAll(async () => {
  if (profileIds.length > 0 || ids.length > 0) {
    await prisma.commissionRule.deleteMany({
      where: {
        OR: [
          { createdById: { in: ids } },
          { captainId: { in: profileIds } },
        ],
      },
    });
    await prisma.session.updateMany({
      where: { userId: { in: ids } },
      data: { replacedBySessionId: null },
    });
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.device.deleteMany({ where: { userId: { in: ids } } });
    await prisma.captainProfile.deleteMany({ where: { userId: { in: ids } } });
  }
  await prisma.$disconnect();
});

describe("captain profiles and company commission", () => {
  it("keeps a separate active-order limit for each captain", async () => {
    const admin = await token("admin");
    const listed = await request(app)
      .get("/captains?pageSize=100")
      .set("authorization", `Bearer ${admin}`);
    expect(listed.status).toBe(200);
    expect(listed.body.page.pageSize).toBe(100);
    const one = listed.body.captains.find(
      (item: { displayName: string }) => item.displayName === "one",
    );
    const two = listed.body.captains.find(
      (item: { displayName: string }) => item.displayName === "two",
    );
    expect(one.maxActiveOrders).toBe(1);
    expect(two.maxActiveOrders).toBe(4);
    expect(one.claimBlock).toBe("unavailable");

    const controller = await token("controller");
    const denied = await request(app)
      .patch(`/captains/${two.id}/limit`)
      .set("authorization", `Bearer ${controller}`)
      .send({ maxActiveOrders: 5 });
    expect(denied.status).toBe(403);

    const updated = await request(app)
      .patch(`/captains/${two.id}/limit`)
      .set("authorization", `Bearer ${admin}`)
      .send({ maxActiveOrders: 5 });
    expect(updated.status).toBe(200);
    expect(updated.body.captain.maxActiveOrders).toBe(5);
    expect(one.maxActiveOrders).toBe(1);
  });

  it("lists a captain's orders with commission on a paged route", async () => {
    const admin = await token("admin");
    const listed = await request(app)
      .get(`/captains/${profileIds[0]}/orders`)
      .set("authorization", `Bearer ${admin}`);
    expect(listed.status).toBe(200);
    expect(Array.isArray(listed.body.orders)).toBe(true);
    expect(listed.body.page).toMatchObject({
      page: 1,
      pageSize: 20,
    });
    const missing = await request(app)
      .get("/captains/00000000-0000-4000-8000-000000000099/orders")
      .set("authorization", `Bearer ${admin}`);
    expect(missing.status).toBe(404);
  });

  it("stops a suspended captain from claiming and from opening availability", async () => {
    const admin = await token("admin");
    const captain = await token("one");
    const mine = await request(app)
      .get("/captains/me")
      .set("authorization", `Bearer ${captain}`);
    expect(mine.status).toBe(200);
    const opened = await request(app)
      .post("/captains/me/availability")
      .set("authorization", `Bearer ${captain}`)
      .send({ availability: "AVAILABLE" });
    expect(opened.status).toBe(200);
    expect(opened.body.captain.claimBlock).toBeNull();

    const suspended = await request(app)
      .post(`/captains/${mine.body.captain.id}/suspend`)
      .set("authorization", `Bearer ${admin}`);
    expect(suspended.status).toBe(200);
    expect(suspended.body.captain.status).toBe("SUSPENDED");
    expect(suspended.body.captain.availability).toBe("UNAVAILABLE");
    expect(suspended.body.captain.claimBlock).toBe("suspended");

    const blocked = await request(app)
      .post("/auth/login")
      .send({ phone: phoneOf("one"), password, platform: "web" });
    expect(blocked.status).toBe(403);
    expect(blocked.body.tokens).toBeUndefined();

    const forced = await request(app)
      .patch(`/captains/${mine.body.captain.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ availability: "AVAILABLE", notes: null });
    expect(forced.status).toBe(409);
    expect(forced.body.error.code).toBe("account_blocked");

    const resumed = await request(app)
      .post(`/captains/${mine.body.captain.id}/resume`)
      .set("authorization", `Bearer ${admin}`);
    expect(resumed.status).toBe(200);
    expect(resumed.body.captain.status).toBe("ACTIVE");
    expect(resumed.body.captain.claimBlock).toBe("unavailable");
  });

  it("becomes available when the app opens unless the captain switched off", async () => {
    const captain = await token("two");
    const opened = await request(app)
      .get("/captains/me")
      .set("authorization", `Bearer ${captain}`);
    expect(opened.status).toBe(200);
    expect(opened.body.captain.availability).toBe("AVAILABLE");
    expect(opened.body.captain.claimBlock).toBeNull();

    const closed = await request(app)
      .post("/captains/me/availability")
      .set("authorization", `Bearer ${captain}`)
      .send({ availability: "UNAVAILABLE" });
    expect(closed.status).toBe(200);
    expect(closed.body.captain.availability).toBe("UNAVAILABLE");

    const again = await request(app)
      .get("/captains/me")
      .set("authorization", `Bearer ${captain}`);
    expect(again.status).toBe(200);
    expect(again.body.captain.availability).toBe("UNAVAILABLE");
    expect(again.body.captain.claimBlock).toBe("unavailable");
  });

  it("keeps one commission percent for every captain", async () => {
    const admin = await token("admin");
    const before = await request(app)
      .get("/settings")
      .set("authorization", `Bearer ${admin}`);
    expect(before.status).toBe(200);
    const original = before.body.settings.commissionPercent as string;

    try {
      const updated = await request(app)
        .patch("/settings")
        .set("authorization", `Bearer ${admin}`)
        .send({ commissionPercent: "15" });
      expect(updated.status).toBe(200);
      expect(updated.body.settings.commissionPercent).toBe("15");

      const again = await request(app)
        .get("/settings")
        .set("authorization", `Bearer ${admin}`);
      expect(again.body.settings.commissionPercent).toBe("15");

      const rejected = await request(app)
        .patch("/settings")
        .set("authorization", `Bearer ${admin}`)
        .send({ commissionPercent: "150" });
      expect(rejected.status).toBe(400);
      expect(rejected.body.error.code).toBe("invalid_rate");

      const controller = await token("controller");
      const visible = await request(app)
        .get("/settings")
        .set("authorization", `Bearer ${controller}`);
      expect(visible.status).toBe(200);
      expect(visible.body.settings.commissionPercent).toBe("15");
      const denied = await request(app)
        .patch("/settings")
        .set("authorization", `Bearer ${controller}`)
        .send({ commissionPercent: "10" });
      expect(denied.status).toBe(403);
    } finally {
      const restored = await request(app)
        .patch("/settings")
        .set("authorization", `Bearer ${admin}`)
        .send({ commissionPercent: original });
      expect(restored.status).toBe(200);
      expect(restored.body.settings.commissionPercent).toBe(original);
    }
  });
});
