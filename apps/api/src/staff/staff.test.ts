import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthService } from "../auth/service.js";
import { hashPassword } from "../auth/passwords.js";
import { createApp } from "../app.js";
import { createLogger } from "../lib/logger.js";
import { createPrismaClient } from "../lib/prisma.js";
import { createStaffService } from "./service.js";

for (const candidate of [
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env"),
]) {
  if (!process.env.DATABASE_URL && existsSync(candidate)) {
    process.loadEnvFile(candidate);
  }
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required for staff tests");
}

const run = randomBytes(3).toString("hex");
const name = (suffix: string) => `staff.${run}.${suffix}`;
const phoneOf = (suffix: string) => {
  const serial = BigInt(`0x${run}`).toString(10).padStart(7, "0").slice(-7);
  const index = ["admin", "controller", "member", "captain", "other", "temp"].indexOf(suffix);
  return `098${serial}${index >= 0 ? index + 1 : 8}`;
};
const password = "Staff-Test-Pass-1";
const prisma = createPrismaClient();
const auth = createAuthService({
  prisma,
  secret: "staff-test-auth-secret-32-characters",
  accessTtlSeconds: 900,
  refreshTtlSeconds: 3600,
});
const staff = createStaffService({ prisma });
const app = createApp({
  logger: createLogger("silent"),
  checkDatabase: async () => undefined,
  auth,
  staff,
});

const ids: string[] = [];

async function userId(phone: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { phone } });
  ids.push(user.id);
  return user.id;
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
  for (const [suffix, role] of [
    ["admin", "ADMIN"],
    ["controller", "CONTROLLER"],
    ["member", "CONTROLLER"],
  ] as const) {
    const created = await prisma.user.create({
      data: {
        username: name(suffix),
        phone: phoneOf(suffix),
        displayName: suffix,
        passwordHash,
        status: "ACTIVE",
        roleLinks: { create: { roleId: roleId(role) } },
      },
    });
    ids.push(created.id);
  }
});

afterAll(async () => {
  if (ids.length > 0) {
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

async function token(suffix: string, attempt = password): Promise<string> {
  const response = await request(app)
    .post("/auth/login")
    .send({ phone: phoneOf(suffix), password: attempt, platform: "web" });
  expect(response.status).toBe(200);
  return response.body.tokens.accessToken as string;
}

describe("staff accounts", () => {
  it("does not expose a public registration route", async () => {
    const response = await request(app)
      .post("/auth/register")
      .send({ username: name("public"), password });
    expect(response.status).toBe(404);
  });

  it("lets an admin create a captain and refuses a controller", async () => {
    const admin = await token("admin");
    const created = await request(app)
      .post("/staff")
      .set("authorization", `Bearer ${admin}`)
      .send({
        displayName: "كابتن تجريبي",
        password: "Captain-Pass-1",
        role: "CAPTAIN",
        phone: phoneOf("captain"),
      });
    expect(created.status).toBe(201);
    const createdId = await userId(phoneOf("captain"));
    const profile = await prisma.captainProfile.findUnique({
      where: { userId: createdId },
    });
    expect(profile?.maxActiveOrders).toBe(3);
    expect(created.body.staff).toMatchObject({
      username: `u${phoneOf("captain")}`,
      roles: ["CAPTAIN"],
      status: "ACTIVE",
    });
    expect(JSON.stringify(created.body)).not.toContain("passwordHash");

    const controller = await token("controller");
    const denied = await request(app)
      .post("/staff")
      .set("authorization", `Bearer ${controller}`)
      .send({
        displayName: "ممنوع",
        password: "Other-Pass-11",
        role: "CONTROLLER",
        phone: phoneOf("other"),
      });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("forbidden");
  });

  it("rejects a duplicate phone", async () => {
    const admin = await token("admin");
    const duplicate = await request(app)
      .post("/staff")
      .set("authorization", `Bearer ${admin}`)
      .send({
        displayName: "مكرر",
        password: "Duplicate-1",
        role: "CAPTAIN",
        phone: phoneOf("captain"),
      });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("phone_taken");
  });

  it("changes the signed-in password and rejects the old one", async () => {
    const access = await token("member");
    const changed = await request(app)
      .post("/auth/password")
      .set("authorization", `Bearer ${access}`)
      .send({
        currentPassword: password,
        newPassword: "Controller-Next-2",
      });
    expect(changed.status).toBe(204);
    const oldLogin = await request(app).post("/auth/login").send({
      phone: phoneOf("member"),
      password,
      platform: "web",
    });
    expect(oldLogin.status).toBe(401);
    const nextLogin = await request(app).post("/auth/login").send({
      phone: phoneOf("member"),
      password: "Controller-Next-2",
      platform: "web",
    });
    expect(nextLogin.status).toBe(200);
  });

  it("deactivates a created account and blocks its login", async () => {
    const admin = await token("admin");
    const captain = await prisma.user.findUniqueOrThrow({
      where: { phone: phoneOf("captain") },
    });
    const deactivated = await request(app)
      .post(`/staff/${captain.id}/deactivate`)
      .set("authorization", `Bearer ${admin}`);
    expect(deactivated.status).toBe(204);
    const login = await request(app).post("/auth/login").send({
      phone: phoneOf("captain"),
      password: "Captain-Pass-1",
      platform: "web",
    });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe("account_unavailable");
  });

  it("updates a display name and refuses to delete an account that already acted", async () => {
    const admin = await token("admin");
    const member = await prisma.user.findUniqueOrThrow({
      where: { phone: phoneOf("member") },
    });
    const updated = await request(app)
      .patch(`/staff/${member.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({
        displayName: "متحكم معدّل",
        role: "CONTROLLER",
        phone: phoneOf("member"),
      });
    expect(updated.status).toBe(200);
    expect(updated.body.staff.displayName).toBe("متحكم معدّل");

    const removed = await request(app)
      .delete(`/staff/${member.id}`)
      .set("authorization", `Bearer ${admin}`);
    expect(removed.status).toBe(409);
    expect(removed.body.error.code).toBe("blocked");
  });

  it("lists a captain's orders with commission on a paged staff route", async () => {
    const admin = await token("admin");
    const captainId = await userId(phoneOf("captain"));
    const listed = await request(app)
      .get(`/staff/${captainId}/orders`)
      .set("authorization", `Bearer ${admin}`);
    expect(listed.status).toBe(200);
    expect(Array.isArray(listed.body.orders)).toBe(true);
    expect(listed.body.page).toMatchObject({
      page: 1,
      pageSize: 20,
    });
    const memberId = await userId(phoneOf("member"));
    const empty = await request(app)
      .get(`/staff/${memberId}/orders`)
      .set("authorization", `Bearer ${admin}`);
    expect(empty.status).toBe(200);
    expect(empty.body.orders).toEqual([]);
    expect(empty.body.page.total).toBe(0);
  });

  it("deletes an account that has no audit trail", async () => {
    const admin = await token("admin");
    const created = await request(app)
      .post("/staff")
      .set("authorization", `Bearer ${admin}`)
      .send({
        displayName: "مؤقت",
        password: "Temp-Pass-11",
        role: "CONTROLLER",
        phone: phoneOf("temp"),
      });
    expect(created.status).toBe(201);
    const id = created.body.staff.id as string;
    const removed = await request(app)
      .delete(`/staff/${id}`)
      .set("authorization", `Bearer ${admin}`);
    expect(removed.status).toBe(204);
    const missing = await prisma.user.findUnique({ where: { id } });
    expect(missing).toBeNull();
  });
});
