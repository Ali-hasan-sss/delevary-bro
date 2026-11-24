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
import { createPrismaClient } from "../lib/prisma.js";
import { createStaffService } from "../staff/service.js";
import { createEquipmentService } from "./service.js";
import { createCustodyService } from "../custody/service.js";

for (const candidate of [
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env"),
]) {
  if (!process.env.DATABASE_URL && existsSync(candidate)) {
    process.loadEnvFile(candidate);
  }
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required for equipment tests");
}

const run = randomBytes(3).toString("hex");
const name = (suffix: string) => `equip.${run}.${suffix}`;
const phoneOf = (suffix: string) => {
  const serial = BigInt(`0x${run}`).toString(10).padStart(7, "0").slice(-7);
  const index = ["admin", "controller", "captain"].indexOf(suffix);
  return `096${serial}${index + 1}`;
};
const password = "Equip-Pass-11";
const prisma = createPrismaClient();
const auth = createAuthService({
  prisma,
  secret: "equip-test-auth-secret-32-characters!",
  accessTtlSeconds: 900,
  refreshTtlSeconds: 3600,
});
const equipment = createEquipmentService({ prisma });
const custody = createCustodyService({ prisma });
const app = createApp({
  logger: createLogger("silent"),
  checkDatabase: async () => undefined,
  auth,
  staff: createStaffService({
    prisma,
    standingCustody: (captainId) => custody.standingBalance(captainId),
    listEquipment: (userId) => equipment.listHeldByUser(userId),
  }),
  captains: createCaptainsService({
    prisma,
    standingCustody: (captainId) => custody.standingBalance(captainId),
    listEquipment: (userId) => equipment.listHeldByUser(userId),
  }),
  custody,
  equipment,
});

const ids: string[] = [];
let controllerId = "";
let captainUserId = "";
let captainProfileId = "";
let typeId = "";

async function token(suffix: string): Promise<string> {
  const response = await request(app)
    .post("/auth/login")
    .send({ phone: phoneOf(suffix), password, platform: "web" });
  expect(response.status).toBe(200);
  return response.body.tokens.accessToken as string;
}

beforeAll(async () => {
  const passwordHash = await hashPassword(password);
  const roles = await prisma.role.findMany();
  const roleId = (key: string) => {
    const role = roles.find((row) => row.key === key);
    if (!role) {
      throw new Error(`missing role ${key}`);
    }
    return role.id;
  };
  for (const [suffix, role, limit] of [
    ["admin", "ADMIN", null],
    ["controller", "CONTROLLER", null],
    ["captain", "CAPTAIN", 2],
  ] as const) {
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
                create: { maxActiveOrders: limit, availability: "AVAILABLE" },
              },
            }),
      },
      include: { captainProfile: true },
    });
    ids.push(created.id);
    if (suffix === "controller") {
      controllerId = created.id;
    }
    if (created.captainProfile) {
      captainUserId = created.id;
      captainProfileId = created.captainProfile.id;
    }
  }
  const bag = await prisma.equipmentType.findUniqueOrThrow({
    where: { code: "BAG" },
  });
  typeId = bag.id;
});

afterAll(async () => {
  if (ids.length > 0) {
    await prisma.session.updateMany({
      where: { userId: { in: ids } },
      data: { replacedBySessionId: null },
    });
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.device.deleteMany({ where: { userId: { in: ids } } });
  }
  await prisma.$disconnect();
});

describe("equipment custody", () => {
  it("assigns company items to captains and controllers and blocks deactivate", async () => {
    const admin = await token("admin");
    const created = await request(app)
      .post("/equipment/items")
      .set("authorization", `Bearer ${admin}`)
      .send({ typeId, assetCode: `BAG-${run}` });
    expect(created.status).toBe(201);
    const itemId = created.body.item.id as string;

    const assignedCaptain = await request(app)
      .post("/equipment/assign")
      .set("authorization", `Bearer ${admin}`)
      .send({ itemId, holderUserId: captainUserId });
    expect(assignedCaptain.status).toBe(201);

    const detail = await request(app)
      .get(`/captains/${captainProfileId}/detail`)
      .set("authorization", `Bearer ${admin}`);
    expect(detail.status).toBe(200);
    expect(detail.body.detail.equipment).toHaveLength(1);

    const blocked = await request(app)
      .post(`/staff/${captainUserId}/deactivate`)
      .set("authorization", `Bearer ${admin}`);
    expect(blocked.status).toBe(409);

    const returned = await request(app)
      .post(
        `/equipment/assignments/${assignedCaptain.body.assignment.assignmentId}/return`,
      )
      .set("authorization", `Bearer ${admin}`)
      .send({ condition: "GOOD" });
    expect(returned.status).toBe(200);

    const second = await request(app)
      .post("/equipment/items")
      .set("authorization", `Bearer ${admin}`)
      .send({ typeId, assetCode: `BAG-C-${run}` });
    expect(second.status).toBe(201);
    const toController = await request(app)
      .post("/equipment/assign")
      .set("authorization", `Bearer ${admin}`)
      .send({ itemId: second.body.item.id, holderUserId: controllerId });
    expect(toController.status).toBe(201);

    const staffDetail = await request(app)
      .get(`/staff/${controllerId}/detail`)
      .set("authorization", `Bearer ${admin}`);
    expect(staffDetail.status).toBe(200);
    expect(staffDetail.body.detail.equipment).toHaveLength(1);
  });
});
