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
import { createStoresService } from "./service.js";

for (const candidate of [
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env"),
]) {
  if (!process.env.DATABASE_URL && existsSync(candidate)) {
    process.loadEnvFile(candidate);
  }
}

const run = randomBytes(3).toString("hex");
const password = "Stores-Pass-11";
const prisma = createPrismaClient();
const auth = createAuthService({
  prisma,
  secret: "stores-test-auth-secret-32-characters",
  accessTtlSeconds: 900,
  refreshTtlSeconds: 3600,
});
const stores = createStoresService(prisma);
const app = createApp({
  logger: createLogger("silent"),
  checkDatabase: async () => undefined,
  auth,
  stores,
});
const ids: string[] = [];

function phone(index: number): string {
  const serial = BigInt(`0x${run}`).toString(10).padStart(7, "0").slice(-7);
  return `094${serial}${index}`;
}

beforeAll(async () => {
  const passwordHash = await hashPassword(password);
  const roles = await prisma.role.findMany({
    where: { key: { in: ["ADMIN", "CAPTAIN"] } },
  });
  for (const [suffix, role, index] of [
    ["admin", "ADMIN", 1],
    ["captain", "CAPTAIN", 2],
  ] as const) {
    const roleId = roles.find((item) => item.key === role)?.id;
    if (!roleId) {
      throw new Error(`missing role ${role}`);
    }
    const created = await prisma.user.create({
      data: {
        username: `stores.${run}.${suffix}`,
        phone: phone(index),
        displayName: suffix,
        passwordHash,
        status: "ACTIVE",
        roleLinks: { create: { roleId } },
        ...(role === "CAPTAIN"
          ? {
              captainProfile: {
                create: { maxActiveOrders: 10, availability: "UNAVAILABLE" },
              },
            }
          : {}),
      },
    });
    ids.push(created.id);
  }
});

afterAll(async () => {
  if (ids.length > 0) {
    await prisma.store.deleteMany({ where: { createdById: { in: ids } } });
    await prisma.session.updateMany({
      where: { userId: { in: ids } },
      data: { replacedBySessionId: null },
    });
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.device.deleteMany({ where: { userId: { in: ids } } });
  }
  await prisma.$disconnect();
});

async function token(index: number): Promise<string> {
  const response = await request(app)
    .post("/auth/login")
    .send({ phone: phone(index), password, platform: "web" });
  expect(response.status).toBe(200);
  return response.body.tokens.accessToken as string;
}

describe("stores", () => {
  it("lets a manager save, filter, and delete a shop", async () => {
    const admin = await token(1);
    const created = await request(app)
      .post("/stores")
      .set("authorization", `Bearer ${admin}`)
      .send({
        name: `سوبر ${run}`,
        kind: "SUPERMARKET",
        addressLine: "المزة",
        phone: "0991234567",
      });
    expect(created.status).toBe(201);
    expect(created.body.store.kind).toBe("SUPERMARKET");
    const listed = await request(app)
      .get("/stores")
      .query({ kind: "SUPERMARKET", q: run, page: 1, pageSize: 20 })
      .set("authorization", `Bearer ${admin}`);
    expect(listed.status).toBe(200);
    expect(listed.body.stores.some((row: { name: string }) => row.name.includes(run))).toBe(
      true,
    );
    const other = await request(app)
      .get("/stores")
      .query({ kind: "BUTCHER", q: run })
      .set("authorization", `Bearer ${admin}`);
    expect(other.body.stores).toEqual([]);
    const captain = await token(2);
    const denied = await request(app)
      .get("/stores")
      .set("authorization", `Bearer ${captain}`);
    expect(denied.status).toBe(403);
    const removed = await request(app)
      .delete(`/stores/${created.body.store.id}`)
      .set("authorization", `Bearer ${admin}`);
    expect(removed.status).toBe(204);
  });
});
