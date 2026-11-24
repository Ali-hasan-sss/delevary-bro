import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthService } from "../auth/service.js";
import { hashPassword } from "../auth/passwords.js";
import { createApp } from "../app.js";
import { createCaptainsService } from "../captains/service.js";
import { createCollectionsService } from "../collections/service.js";
import { createLogger } from "../lib/logger.js";
import { createPrismaClient } from "../lib/prisma.js";
import { createOrdersService } from "../orders/service.js";
import { createSettingsService } from "../settings/service.js";
import { createCustodyService } from "./service.js";

for (const candidate of [
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env"),
]) {
  if (!process.env.DATABASE_URL && existsSync(candidate)) {
    process.loadEnvFile(candidate);
  }
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required for custody tests");
}

const run = randomBytes(3).toString("hex");
const name = (suffix: string) => `phase7.${run}.${suffix}`;
const phoneOf = (suffix: string) => {
  const serial = BigInt(`0x${run}`).toString(10).padStart(7, "0").slice(-7);
  const index = ["admin", "captain"].indexOf(suffix);
  return `097${serial}${index + 1}`;
};
const password = "Phase7-Pass-11";
const prisma = createPrismaClient();
const auth = createAuthService({
  prisma,
  secret: "phase7-test-auth-secret-32-characters",
  accessTtlSeconds: 900,
  refreshTtlSeconds: 3600,
});
const custody = createCustodyService({ prisma });
const collections = createCollectionsService({
  prisma,
  recordPurchaseExpense: (input) => custody.recordPurchaseInTx(input.tx, input),
});
const orders = createOrdersService({
  prisma,
  recordPurchaseExpense: (input) => custody.recordPurchaseInTx(input.tx, input),
  reversePurchaseExpense: (input) =>
    custody.reversePurchaseInTx(input.tx, input),
});
const app = createApp({
  logger: createLogger("silent"),
  checkDatabase: async () => undefined,
  auth,
  captains: createCaptainsService({ prisma }),
  settings: createSettingsService({ prisma }),
  orders,
  custody,
  collections,
});

const ids: string[] = [];
let captainProfileId = "";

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
    ["captain", "CAPTAIN", 3],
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
    if (created.captainProfile) {
      captainProfileId = created.captainProfile.id;
    }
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
  }
  await prisma.$disconnect();
});

describe("phase 7 custody and collections", () => {
  it("issues custody, records purchase from it, collects, then completes", async () => {
    const admin = await token("admin");
    const captain = await token("captain");
    const issued = await request(app)
      .post(`/custody/captains/${captainProfileId}/issue`)
      .set("authorization", `Bearer ${admin}`)
      .send({ amount: "150000", idempotencyKey: `p7-issue-${run}` });
    expect(issued.status).toBe(201);
    expect(issued.body.custody.balance).toBe("150000");

    const again = await request(app)
      .post(`/custody/captains/${captainProfileId}/issue`)
      .set("authorization", `Bearer ${admin}`)
      .send({ amount: "150000", idempotencyKey: `p7-issue-${run}` });
    expect(again.status).toBe(201);
    expect(again.body.custody.balance).toBe("150000");

    const created = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send({
        customerName: "زبون 7",
        customerPhone: `095${BigInt(`0x${run}`).toString(10).padStart(7, "0").slice(-7)}9`,
        purchases: "حليب\nخبز",
        kind: "INTERNAL",
        stopCount: 1,
        purchasePlace: "",
        addressLine: "",
        internalNotes: "",
        latitude: null,
        longitude: null,
      });
    expect(created.status).toBe(201);
    const claimed = await request(app)
      .post(`/orders/${created.body.order.id}/claim`)
      .set("authorization", `Bearer ${captain}`);
    expect(claimed.status).toBe(200);
    const bought = await request(app)
      .post(`/orders/${created.body.order.id}/purchase`)
      .set("authorization", `Bearer ${captain}`)
      .send({
        items: created.body.order.items.map(
          (item: { id: string }, index: number) => ({
            id: item.id,
            lineAmount: index === 0 ? "100000" : "0",
          }),
        ),
      });
    expect(bought.status).toBe(200);
    expect(bought.body.order.itemsSubtotal).toBe("100000");
    expect(bought.body.order.customerTotal).toBe(
      String(100000 + Number(bought.body.order.deliveryFee)),
    );

    const mine = await request(app)
      .get("/custody/me")
      .set("authorization", `Bearer ${captain}`);
    expect(mine.status).toBe(200);
    // Standing debt is cash issued; purchases do not reduce it.
    expect(mine.body.custody.balance).toBe("150000");

    const delivered = await request(app)
      .post(`/orders/${created.body.order.id}/status`)
      .set("authorization", `Bearer ${captain}`)
      .send({ status: "DELIVERED" });
    expect(delivered.status).toBe(200);

    const collected = await request(app)
      .post(`/collections/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${captain}`)
      .send({
        amount: bought.body.order.customerTotal,
        idempotencyKey: `p7-collect-${run}`,
      });
    expect(collected.status).toBe(201);
    expect(collected.body.collection.amount).toBe(bought.body.order.customerTotal);

    const completed = await request(app)
      .post(`/orders/${created.body.order.id}/status`)
      .set("authorization", `Bearer ${captain}`)
      .send({ status: "COMPLETED" });
    expect(completed.status).toBe(200);
    expect(completed.body.order.status).toBe("COMPLETED");

    const captainReturn = await request(app)
      .post("/custody/return")
      .set("authorization", `Bearer ${captain}`)
      .send({ amount: "150000", idempotencyKey: `p7-return-captain-${run}` });
    expect(captainReturn.status).toBe(403);

    const returned = await request(app)
      .post("/custody/return")
      .set("authorization", `Bearer ${admin}`)
      .send({
        amount: "150000",
        captainId: captainProfileId,
        idempotencyKey: `p7-return-${run}`,
      });
    expect(returned.status).toBe(201);
    expect(returned.body.custody.balance).toBe("0");

    const topUp = await request(app)
      .post(`/custody/captains/${captainProfileId}/issue`)
      .set("authorization", `Bearer ${admin}`)
      .send({ amount: "20000", note: "تعزيز", idempotencyKey: `p7-top-${run}` });
    expect(topUp.status).toBe(201);
    const movementId = topUp.body.movement.id as string;

    const edited = await request(app)
      .patch(`/custody/movements/${movementId}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ amount: "25000", note: "تعديل" });
    expect(edited.status).toBe(200);
    expect(edited.body.custody.balance).toBe("25000");

    const latestIssue = (
      edited.body.movements as Array<{
        type: string;
        editable: boolean;
        id: string;
        amount: string;
      }>
    ).find(
      (row) =>
        row.type === "ISSUE" && row.editable && row.amount === "25000",
    );
    expect(latestIssue).toBeTruthy();
    const removed = await request(app)
      .delete(`/custody/movements/${latestIssue!.id}`)
      .set("authorization", `Bearer ${admin}`);
    expect(removed.status).toBe(200);
    expect(removed.body.custody.balance).toBe("0");
  });
});
