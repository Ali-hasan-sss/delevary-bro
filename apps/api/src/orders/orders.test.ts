import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import {
  ACTIVE_ORDER_STATUSES,
  COMPANY_SETTINGS_ID,
  calculateCommission,
} from "@delivery/shared";
import { io as ioClient, type Socket } from "socket.io-client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthService } from "../auth/service.js";
import { hashPassword } from "../auth/passwords.js";
import { createApp } from "../app.js";
import { createCaptainsService } from "../captains/service.js";
import { createCollectionsService } from "../collections/service.js";
import { createCustodyService } from "../custody/service.js";
import { createLogger } from "../lib/logger.js";
import { createPrismaClient } from "../lib/prisma.js";
import { createSettingsService } from "../settings/service.js";
import { publishOrderEvent } from "../realtime/orders.js";
import { attachRealtime } from "../realtime/socket.js";
import { createOrdersService, type OrderEvent } from "./service.js";

for (const candidate of [
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env"),
]) {
  if (!process.env.DATABASE_URL && existsSync(candidate)) {
    process.loadEnvFile(candidate);
  }
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required for order tests");
}

const run = randomBytes(3).toString("hex");
const name = (suffix: string) => `phase6.${run}.${suffix}`;
const phoneOf = (suffix: string) => {
  const serial = BigInt(`0x${run}`).toString(10).padStart(7, "0").slice(-7);
  const index = ["admin", "controller", "one", "two", "tight"].indexOf(suffix);
  return `096${serial}${index + 1}`;
};
const customerPhone = `095${BigInt(`0x${run}`).toString(10).padStart(7, "0").slice(-7)}1`;
const password = "Phase6-Pass-11";
const prisma = createPrismaClient();
const auth = createAuthService({
  prisma,
  secret: "phase6-test-auth-secret-32-characters",
  accessTtlSeconds: 900,
  refreshTtlSeconds: 3600,
});
const published: OrderEvent[] = [];
let failPublish = false;
const custody = createCustodyService({ prisma });
const collections = createCollectionsService({
  prisma,
  recordPurchaseExpense: (input) =>
    custody.recordPurchaseInTx(input.tx, input),
});
const orders = createOrdersService({
  prisma,
  publish(event) {
    published.push(event);
    if (failPublish) {
      throw new Error("socket down");
    }
  },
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
const profiles: Record<string, string> = {};

async function token(suffix: string): Promise<string> {
  const response = await request(app)
    .post("/auth/login")
    .send({ phone: phoneOf(suffix), password, platform: "web" });
  expect(response.status).toBe(200);
  return response.body.tokens.accessToken as string;
}

async function openDuty(suffix: string): Promise<string> {
  const access = await token(suffix);
  const response = await request(app)
    .post("/captains/me/availability")
    .set("authorization", `Bearer ${access}`)
    .send({ availability: "AVAILABLE" });
  expect(response.status).toBe(200);
  return access;
}

async function issueCustody(
  captainSuffix: string,
  amount: string,
): Promise<void> {
  const admin = await token("admin");
  const response = await request(app)
    .post(`/custody/captains/${profiles[captainSuffix]}/issue`)
    .set("authorization", `Bearer ${admin}`)
    .send({ amount, idempotencyKey: `issue-${run}-${captainSuffix}-${amount}-${Date.now()}` });
  expect(response.status).toBe(201);
}

function orderBody(
  place: string,
  name: string | null = `زبون ${run}`,
  extra: {
    kind?: "INTERNAL" | "EXTERNAL";
    stopCount?: number;
    externalBaseFee?: string;
  } = {},
) {
  const kind = extra.kind ?? "INTERNAL";
  return {
    ...(name === null ? {} : { customerName: name }),
    customerPhone,
    purchases: "حليب وخبز",
    purchasePlace: place,
    addressLine: "شارع الاختبار",
    kind,
    stopCount: extra.stopCount ?? 1,
    ...(kind === "EXTERNAL"
      ? { externalBaseFee: extra.externalBaseFee ?? "5000" }
      : {}),
  };
}

function receiptImage(): string {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(40, 0),
  ]).toString("base64");
}

function pricedItems(
  order: { items: Array<{ id: string }> },
  amount = "1000",
) {
  return {
    items: order.items.map((item) => ({
      id: item.id,
      lineAmount: amount,
    })),
  };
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
    ["one", "CAPTAIN", 10],
    ["two", "CAPTAIN", 10],
    ["tight", "CAPTAIN", 1],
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
      profiles[suffix] = created.captainProfile.id;
    }
  }
  await prisma.companySettings.update({
    where: { id: COMPANY_SETTINGS_ID },
    data: { orderBaseFee: "5000", stopFee: "1000" },
  });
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

describe("orders and dispatch", () => {
  it("snapshots the company rate and hides the customer on the queue", async () => {
    const admin = await token("admin");
    const before = await request(app)
      .get("/settings")
      .set("authorization", `Bearer ${admin}`);
    expect(before.status).toBe(200);
    const original = before.body.settings.commissionPercent as string;
    const beforeCount = published.length;
    try {
      const set = await request(app)
        .patch("/settings")
        .set("authorization", `Bearer ${admin}`)
        .send({ commissionPercent: "20", orderBaseFee: "5000", stopFee: "1000" });
      expect(set.status).toBe(200);

      const created = await request(app)
        .post("/orders")
        .set("authorization", `Bearer ${admin}`)
        .send(orderBody("المزة", `زبون ${run}`, {
          kind: "EXTERNAL",
          stopCount: 1,
          externalBaseFee: "10001",
        }));
      expect(created.status).toBe(201);
      expect(created.body.order.commissionAmount).toBe("2001");
      expect(created.body.order.customerTotal).toBe("10001");
      expect(created.body.order.deliveryFee).toBe("10001");
      expect(created.body.order.status).toBe("AVAILABLE");
      expect(created.body.order.timeline).toHaveLength(1);
      expect(created.body.order.itemsSubtotal).toBe("0");
      expect(created.body.order.kind).toBe("EXTERNAL");
      expect(created.body.order.stopCount).toBe(1);

      const fourStops = await request(app)
        .post("/orders")
        .set("authorization", `Bearer ${admin}`)
        .send(orderBody("المزة", `زبون ${run}`, { stopCount: 4 }));
      expect(fourStops.status).toBe(201);
      expect(fourStops.body.order.deliveryFee).toBe("8000");

      const nameless = await request(app)
        .post("/orders")
        .set("authorization", `Bearer ${admin}`)
        .send(orderBody("م", null));
      expect(nameless.status).toBe(201);
      expect(nameless.body.order.customerName).toBeNull();
      expect(nameless.body.order.areaLabel).toBe("م");
      expect(nameless.body.order.items[0].lineAmount).toBe("0");
      expect(nameless.body.order.deliveryFee).toBe("5000");

      const noPlace = await request(app)
        .post("/orders")
        .set("authorization", `Bearer ${admin}`)
        .send({
          ...orderBody("يُتجاهل"),
          purchasePlace: "",
        });
      expect(noPlace.status).toBe(201);
      expect(noPlace.body.order.areaLabel).toBeNull();

      const captain = await token("one");
      const queue = await request(app)
        .get(`/orders/available?q=${created.body.order.code}`)
        .set("authorization", `Bearer ${captain}`);
      expect(queue.status).toBe(200);
      expect(queue.body.page.total).toBe(1);
      const preview = JSON.stringify(queue.body.orders[0]);
      expect(preview).toContain(created.body.order.code);
      expect(preview).toContain("حليب وخبز");
      expect(preview).not.toContain(customerPhone);
      expect(preview).not.toContain("ملاحظة");
      expect(preview).not.toContain("زبون");
      expect(published.length).toBeGreaterThan(beforeCount);
      const upserted = published.find(
        (event) =>
          event.type === "order.available.upserted" &&
          event.preview.code === created.body.order.code,
      );
      expect(upserted?.type).toBe("order.available.upserted");

      const duty = await openDuty("one");
      const claimed = await request(app)
        .post(`/orders/${created.body.order.id}/claim`)
        .set("authorization", `Bearer ${duty}`);
      expect(claimed.status).toBe(200);
      const bought = await request(app)
        .post(`/orders/${created.body.order.id}/purchase`)
        .set("authorization", `Bearer ${duty}`)
        .send(pricedItems(created.body.order, "0"));
      expect(bought.status).toBe(200);
      expect(bought.body.order.status).toBe("ON_THE_WAY");
      expect(bought.body.order.commissionAmount).toBe("2001");
      expect(bought.body.order.captainDeliveryEarning).toBe("8000");
      expect(bought.body.order.commissionRate).toBe("0.200000");
      expect(bought.body.order.itemsSubtotal).toBe("0");
      expect(bought.body.order.customerTotal).toBe("10001");

      const lowered = await request(app)
        .patch("/settings")
        .set("authorization", `Bearer ${admin}`)
        .send({ commissionPercent: "15" });
      expect(lowered.status).toBe(200);
      const again = await request(app)
        .get(`/orders/${created.body.order.id}`)
        .set("authorization", `Bearer ${admin}`);
      expect(again.body.order.commissionAmount).toBe("2001");
      const next = await request(app)
        .post("/orders")
        .set("authorization", `Bearer ${admin}`)
        .send(orderBody("المالكي", `زبون ${run}`, {
          kind: "EXTERNAL",
          stopCount: 1,
          externalBaseFee: "10001",
        }));
      expect(next.status).toBe(201);
      expect(next.body.order.commissionAmount).toBe(
        calculateCommission("10001", "0.150000").commission,
      );

      const denied = await request(app)
        .get(`/orders/${nameless.body.order.id}`)
        .set("authorization", `Bearer ${captain}`);
      expect(denied.status).toBe(404);
    } finally {
      failPublish = false;
      const restored = await request(app)
        .patch("/settings")
        .set("authorization", `Bearer ${admin}`)
        .send({ commissionPercent: original });
      expect(restored.status).toBe(200);
    }
  });

  it("gives one order to exactly one captain under concurrency", async () => {
    const admin = await token("admin");
    const one = await openDuty("one");
    const two = await openDuty("two");
    const created = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send(orderBody("المزة"));
    expect(created.status).toBe(201);
    const [left, right] = await Promise.all([
      request(app)
        .post(`/orders/${created.body.order.id}/claim`)
        .set("authorization", `Bearer ${one}`),
      request(app)
        .post(`/orders/${created.body.order.id}/claim`)
        .set("authorization", `Bearer ${two}`),
    ]);
    const statuses = [left.status, right.status].sort();
    expect(statuses).toEqual([200, 409]);
    const winner = left.status === 200 ? left : right;
    const loser = left.status === 200 ? right : left;
    expect(loser.body.error.code).toBe("claim_lost");
    expect(winner.body.order.assignedCaptainId).toBeTruthy();
    expect(winner.body.order.customerPhone).toBe(customerPhone);
    const open = await prisma.orderAssignment.count({
      where: { orderId: created.body.order.id, releasedAt: null },
    });
    expect(open).toBe(1);
    const assigned = published.filter(
      (event) =>
        event.type === "order.assigned" &&
        event.orderId === created.body.order.id,
    );
    expect(assigned).toHaveLength(1);
  });

  it("stops a captain from passing the active-order limit", async () => {
    const admin = await token("admin");
    const tight = await openDuty("tight");
    const first = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send(orderBody("دمر"));
    const second = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send(orderBody("دمر"));
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const [left, right] = await Promise.all([
      request(app)
        .post(`/orders/${first.body.order.id}/claim`)
        .set("authorization", `Bearer ${tight}`),
      request(app)
        .post(`/orders/${second.body.order.id}/claim`)
        .set("authorization", `Bearer ${tight}`),
    ]);
    expect([left.status, right.status].sort()).toEqual([200, 409]);
    const denied = left.status === 409 ? left : right;
    expect(denied.body.error.code).toBe("at_capacity");
    const active = await prisma.order.count({
      where: {
        assignedCaptainId: profiles.tight,
        status: { in: [...ACTIVE_ORDER_STATUSES] },
      },
    });
    expect(active).toBe(1);
  });

  it("still lists a delivered order and lets the captain claim another", async () => {
    const admin = await token("admin");
    const one = await openDuty("one");
    await issueCustody("one", "50000");
    const created = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send(orderBody("المالكي"));
    expect(created.status).toBe(201);
    const claimed = await request(app)
      .post(`/orders/${created.body.order.id}/claim`)
      .set("authorization", `Bearer ${one}`);
    expect(claimed.status).toBe(200);
    const bought = await request(app)
      .post(`/orders/${created.body.order.id}/purchase`)
      .set("authorization", `Bearer ${one}`)
      .send(pricedItems(created.body.order));
    expect(bought.status).toBe(200);
    expect(bought.body.order.deliveryFee).toBe("5000");
    expect(bought.body.order.itemsSubtotal).toBe("1000");
    expect(bought.body.order.customerTotal).toBe("6000");
    const delivered = await request(app)
      .post(`/orders/${created.body.order.id}/status`)
      .set("authorization", `Bearer ${one}`)
      .send({ status: "DELIVERED" });
    expect(delivered.status).toBe(200);
    const occupied = await prisma.order.count({
      where: {
        assignedCaptainId: profiles.one,
        status: { in: [...ACTIVE_ORDER_STATUSES] },
      },
    });
    const previous = await prisma.captainProfile.findUnique({
      where: { id: profiles.one },
    });
    await prisma.captainProfile.update({
      where: { id: profiles.one },
      data: { maxActiveOrders: occupied + 1 },
    });
    try {
      const next = await request(app)
        .post("/orders")
        .set("authorization", `Bearer ${admin}`)
        .send(orderBody("المالكي"));
      expect(next.status).toBe(201);
      const again = await request(app)
        .post(`/orders/${next.body.order.id}/claim`)
        .set("authorization", `Bearer ${one}`);
      expect(again.status).toBe(200);
      const mine = await request(app)
        .get("/orders/mine")
        .query({ pageSize: 100 })
        .set("authorization", `Bearer ${one}`);
      expect(mine.status).toBe(200);
      const ids = mine.body.orders.map((order: { id: string }) => order.id);
      expect(ids).toContain(created.body.order.id);
      expect(ids).toContain(next.body.order.id);
    } finally {
      await prisma.captainProfile.update({
        where: { id: profiles.one },
        data: { maxActiveOrders: previous?.maxActiveOrders ?? 10 },
      });
    }
  });

  it("walks the assigned order to delivered and refuses completion", async () => {
    const admin = await token("admin");
    const one = await openDuty("one");
    await issueCustody("one", "50000");
    const created = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send(orderBody("كفرسوسة"));
    expect(created.status).toBe(201);
    expect(created.body.order.deliveryFee).toBe("5000");
    const claimed = await request(app)
      .post(`/orders/${created.body.order.id}/claim`)
      .set("authorization", `Bearer ${one}`);
    expect(claimed.status).toBe(200);
    const skipped = await request(app)
      .post(`/orders/${created.body.order.id}/status`)
      .set("authorization", `Bearer ${one}`)
      .send({ status: "DELIVERED" });
    expect(skipped.status).toBe(409);
    const bought = await request(app)
      .post(`/orders/${created.body.order.id}/purchase`)
      .set("authorization", `Bearer ${one}`)
      .send(pricedItems(created.body.order, "2500"));
    expect(bought.status).toBe(200);
    expect(bought.body.order.status).toBe("ON_THE_WAY");
    expect(bought.body.order.items[0].lineAmount).toBe("2500");
    expect(bought.body.order.customerTotal).toBe("7500");
    const delivered = await request(app)
      .post(`/orders/${created.body.order.id}/status`)
      .set("authorization", `Bearer ${one}`)
      .send({ status: "DELIVERED" });
    expect(delivered.status).toBe(200);
    expect(delivered.body.order.status).toBe("DELIVERED");
    const staffMove = await request(app)
      .post(`/orders/${created.body.order.id}/status`)
      .set("authorization", `Bearer ${admin}`)
      .send({ status: "COMPLETED" });
    expect(staffMove.status).toBe(403);
    const completed = await request(app)
      .post(`/orders/${created.body.order.id}/status`)
      .set("authorization", `Bearer ${one}`)
      .send({ status: "COMPLETED" });
    expect(completed.status).toBe(409);
    expect(completed.body.error.code).toBe("completion_blocked");
    const still = await request(app)
      .get(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${admin}`);
    expect(still.body.order.status).toBe("DELIVERED");
    expect(still.body.order.timeline.length).toBeGreaterThanOrEqual(4);
    const waited = await request(app)
      .patch(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ waitMinutes: 35 });
    expect(waited.status).toBe(200);
    expect(waited.body.order.status).toBe("DELIVERED");
    expect(waited.body.order.waitMinutes).toBe(35);
    const settings = await prisma.companySettings.findUniqueOrThrow({
      where: { id: COMPANY_SETTINGS_ID },
    });
    const waitFee =
      Math.floor((35 - 5) / 5) * Number(settings.waitBlockFee.toFixed(0));
    expect(waited.body.order.waitFee).toBe(String(waitFee));
    expect(waited.body.order.customerTotal).toBe(String(7500 + waitFee));
    const waitCommission = calculateCommission(
      String(5000 + waitFee),
      waited.body.order.commissionRate as string,
    );
    expect(waited.body.order.commissionAmount).toBe(waitCommission.commission);
    expect(waited.body.order.captainDeliveryEarning).toBe(
      waitCommission.captainDeliveryEarning,
    );
    const purchasesBlocked = await request(app)
      .patch(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ purchases: "حليب\nخبز", waitMinutes: 35 });
    expect(purchasesBlocked.status).toBe(409);
    const marked = await request(app)
      .post(`/orders/${created.body.order.id}/invoice-sent`)
      .set("authorization", `Bearer ${admin}`);
    expect(marked.status).toBe(200);
    const afterInvoice = await request(app)
      .patch(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ waitMinutes: 10 });
    expect(afterInvoice.status).toBe(409);
  });

  it("keeps manual assign and release behind their permissions", async () => {
    const admin = await token("admin");
    const controller = await token("controller");
    await openDuty("two");
    const created = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${controller}`)
      .send(orderBody("برزة"));
    expect(created.status).toBe(201);
    const deniedClaim = await request(app)
      .post(`/orders/${created.body.order.id}/claim`)
      .set("authorization", `Bearer ${controller}`);
    expect(deniedClaim.status).toBe(403);
    const deniedAssign = await request(app)
      .post(`/orders/${created.body.order.id}/assign`)
      .set("authorization", `Bearer ${controller}`)
      .send({ captainId: profiles.two });
    expect(deniedAssign.status).toBe(403);
    const assigned = await request(app)
      .post(`/orders/${created.body.order.id}/assign`)
      .set("authorization", `Bearer ${admin}`)
      .send({ captainId: profiles.two });
    expect(assigned.status).toBe(200);
    expect(assigned.body.order.assignedCaptainId).toBe(profiles.two);
    const deniedRelease = await request(app)
      .post(`/orders/${created.body.order.id}/release`)
      .set("authorization", `Bearer ${controller}`)
      .send({ reason: "ليس من صلاحيته" });
    expect(deniedRelease.status).toBe(403);
    const released = await request(app)
      .post(`/orders/${created.body.order.id}/release`)
      .set("authorization", `Bearer ${admin}`)
      .send({ reason: "الكابتن انسحب" });
    expect(released.status).toBe(200);
    expect(released.body.order.status).toBe("AVAILABLE");
    expect(released.body.order.assignedCaptainId).toBeNull();
    const history = await prisma.orderAssignment.count({
      where: { orderId: created.body.order.id },
    });
    expect(history).toBe(1);
    const cancelled = await request(app)
      .post(`/orders/${created.body.order.id}/cancel`)
      .set("authorization", `Bearer ${controller}`)
      .send({ reason: "الزبون ألغى" });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.order.status).toBe("CANCELLED");
    const open = await prisma.orderAssignment.count({
      where: { orderId: created.body.order.id, releasedAt: null },
    });
    expect(open).toBe(0);
  });

  it("treats a repeated claim key as the same assignment", async () => {
    const admin = await token("admin");
    const one = await openDuty("one");
    const created = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send(orderBody("المزة"));
    const other = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send(orderBody("المزة"));
    const key = `claim${run}retry`;
    const first = await request(app)
      .post(`/orders/${created.body.order.id}/claim`)
      .set("authorization", `Bearer ${one}`)
      .set("idempotency-key", key);
    const second = await request(app)
      .post(`/orders/${created.body.order.id}/claim`)
      .set("authorization", `Bearer ${one}`)
      .set("idempotency-key", key);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.order.id).toBe(created.body.order.id);
    const conflict = await request(app)
      .post(`/orders/${other.body.order.id}/claim`)
      .set("authorization", `Bearer ${one}`)
      .set("idempotency-key", key);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("idempotency_conflict");
  });

  it("stores the purchase invoice on the assigned order", async () => {
    const admin = await token("admin");
    const one = await openDuty("one");
    const two = await token("two");
    const created = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send(orderBody("المزة", null));
    expect(created.status).toBe(201);
    const claimed = await request(app)
      .post(`/orders/${created.body.order.id}/claim`)
      .set("authorization", `Bearer ${one}`);
    expect(claimed.status).toBe(200);
    const image = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(40, 0),
    ]).toString("base64");
    const saved = await request(app)
      .post(`/orders/${created.body.order.id}/receipt`)
      .set("authorization", `Bearer ${one}`)
      .send({ image });
    expect(saved.status).toBe(200);
    expect(saved.body.order.hasReceipt).toBe(true);
    expect(saved.body.order.status).toBe("ASSIGNED");
    const file = await request(app)
      .get(`/orders/${created.body.order.id}/receipt`)
      .set("authorization", `Bearer ${admin}`);
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toContain("image/jpeg");
    const hidden = await request(app)
      .get(`/orders/${created.body.order.id}/receipt`)
      .set("authorization", `Bearer ${two}`);
    expect(hidden.status).toBe(404);
  });

  it("revises purchases and tells the assigned captain", async () => {
    const admin = await token("admin");
    const one = await openDuty("one");
    await issueCustody("one", "200000");
    const captain = await token("one");
    const created = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send({
        ...orderBody("المزة"),
        purchases: "حليب\nخبز",
      });
    expect(created.status).toBe(201);
    expect(created.body.order.items).toHaveLength(2);
    expect(
      created.body.order.items.map((item: { description: string }) => item.description),
    ).toEqual(["حليب", "خبز"]);
    const before = published.length;
    const open = await request(app)
      .patch(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ purchases: "حليب\nخبز\nبيض" });
    expect(open.status).toBe(200);
    expect(open.body.order.items.map((item: { description: string }) => item.description)).toEqual([
      "حليب",
      "خبز",
      "بيض",
    ]);
    expect(open.body.order.items[0].lineAmount).toBe("0");
    expect(open.body.order.deliveryFee).toBe("5000");
    expect(open.body.order.customerTotal).toBe("5000");
    expect(open.body.order.status).toBe("AVAILABLE");
    const preview = published
      .slice(before)
      .find((event) => event.type === "order.available.upserted");
    expect(preview?.type === "order.available.upserted" && preview.preview.purchaseSummary).toBe(
      "حليب · خبز · بيض",
    );
    const denied = await request(app)
      .patch(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${captain}`)
      .send({ purchases: "لا يصل" });
    expect(denied.status).toBe(403);

    const claimed = await request(app)
      .post(`/orders/${created.body.order.id}/claim`)
      .set("authorization", `Bearer ${one}`);
    expect(claimed.status).toBe(200);
    const mark = published.length;
    const revised = await request(app)
      .patch(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ purchases: "حليب\nخبز\nبيض\nجبن" });
    expect(revised.status).toBe(200);
    const notice = published.slice(mark).find((event) => event.type === "order.updated");
    expect(notice).toMatchObject({
      type: "order.updated",
      orderId: created.body.order.id,
      captainId: claimed.body.order.assignedCaptainId,
      purchaseSummary: "حليب · خبز · بيض · جبن",
      repurchase: false,
    });
    expect(
      notice && notice.type === "order.updated"
        ? notice.items.map((item) => item.description)
        : [],
    ).toEqual(["حليب", "خبز", "بيض", "جبن"]);
    const bought = await request(app)
      .post(`/orders/${created.body.order.id}/purchase`)
      .set("authorization", `Bearer ${captain}`)
      .send({
        items: revised.body.order.items.map(
          (item: { id: string }, index: number) => ({
            id: item.id,
            lineAmount: String((index + 1) * 1000),
          }),
        ),
      });
    expect(bought.status).toBe(200);
    expect(bought.body.order.status).toBe("ON_THE_WAY");
    expect(bought.body.order.itemsSubtotal).toBe("10000");
    expect(bought.body.order.customerTotal).toBe("15000");
    const markBack = published.length;
    const added = await request(app)
      .patch(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ purchases: "حليب\nخبز\nبيض\nجبن\nزيت" });
    expect(added.status).toBe(200);
    expect(added.body.order.status).toBe("ASSIGNED");
    expect(added.body.order.deliveryFee).toBe("5000");
    expect(
      added.body.order.items.map((item: { description: string; lineAmount: string }) => [
        item.description,
        item.lineAmount,
      ]),
    ).toEqual([
      ["حليب", "1000"],
      ["خبز", "2000"],
      ["بيض", "3000"],
      ["جبن", "4000"],
      ["زيت", "0"],
    ]);
    expect(added.body.order.itemsSubtotal).toBe("10000");
    const back = published.slice(markBack).find((event) => event.type === "order.updated");
    expect(back).toMatchObject({ repurchase: true });
    expect(
      back && back.type === "order.updated"
        ? back.items.map((item) => [item.description, item.lineAmount])
        : [],
    ).toEqual([
      ["حليب", "1000"],
      ["خبز", "2000"],
      ["بيض", "3000"],
      ["جبن", "4000"],
      ["زيت", "0"],
    ]);
    const statusBack = published
      .slice(markBack)
      .find((event) => event.type === "order.status.changed");
    expect(statusBack).toMatchObject({
      type: "order.status.changed",
      fromStatus: "ON_THE_WAY",
      toStatus: "ASSIGNED",
    });
    const againAfterAdd = await request(app)
      .post(`/orders/${created.body.order.id}/purchase`)
      .set("authorization", `Bearer ${captain}`)
      .send({
        items: added.body.order.items.map(
          (item: { id: string; lineAmount: string }) => ({
            id: item.id,
            lineAmount: item.lineAmount === "0" ? "800" : item.lineAmount,
          }),
        ),
      });
    expect(againAfterAdd.status).toBe(200);
    expect(againAfterAdd.body.order.status).toBe("ON_THE_WAY");
    expect(againAfterAdd.body.order.itemsSubtotal).toBe("10800");
    expect(againAfterAdd.body.order.customerTotal).toBe("15800");
    const joined = await request(app)
      .patch(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({
        purchases: "حليب · خبز · بيض · جبن · زيت · لبن",
      });
    expect(joined.status).toBe(200);
    expect(joined.body.order.status).toBe("ASSIGNED");
    expect(
      joined.body.order.items.map((item: { description: string; lineAmount: string }) => [
        item.description,
        item.lineAmount,
      ]),
    ).toEqual([
      ["حليب", "1000"],
      ["خبز", "2000"],
      ["بيض", "3000"],
      ["جبن", "4000"],
      ["زيت", "800"],
      ["لبن", "0"],
    ]);
    const pricedJoined = await request(app)
      .post(`/orders/${created.body.order.id}/purchase`)
      .set("authorization", `Bearer ${captain}`)
      .send({
        items: joined.body.order.items.map(
          (item: { id: string; lineAmount: string }) => ({
            id: item.id,
            lineAmount: item.lineAmount === "0" ? "900" : item.lineAmount,
          }),
        ),
      });
    expect(pricedJoined.status).toBe(200);
    expect(pricedJoined.body.order.status).toBe("ON_THE_WAY");
    expect(pricedJoined.body.order.itemsSubtotal).toBe("11700");
    const bumped = await request(app)
      .patch(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ purchases: "حليب\nخبز\nبيض\nجبن\nزيت\nشاي", stopCount: 3 });
    expect(bumped.status).toBe(200);
    expect(bumped.body.order.status).toBe("ASSIGNED");
    expect(bumped.body.order.stopCount).toBe(3);
    expect(bumped.body.order.deliveryFee).toBe("7000");
    expect(
      bumped.body.order.items.map((item: { description: string; lineAmount: string }) => [
        item.description,
        item.lineAmount,
      ]),
    ).toEqual([
      ["حليب", "1000"],
      ["خبز", "2000"],
      ["بيض", "3000"],
      ["جبن", "4000"],
      ["زيت", "800"],
      ["شاي", "0"],
    ]);
    const pricedEvent = published.find(
      (event) =>
        event.type === "order.priced" &&
        event.orderId === created.body.order.id &&
        event.deliveryFee === "7000",
    );
    expect(pricedEvent?.type).toBe("order.priced");
    const cutStops = await request(app)
      .patch(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ purchases: "حليب\nخبز\nبيض\nجبن\nزيت\nشاي", stopCount: 2 });
    expect(cutStops.status).toBe(200);
    expect(cutStops.body.order.stopCount).toBe(2);
    expect(cutStops.body.order.deliveryFee).toBe("6000");
    expect(cutStops.body.order.status).toBe("ASSIGNED");
    const again = await request(app)
      .post(`/orders/${created.body.order.id}/purchase`)
      .set("authorization", `Bearer ${captain}`)
      .send({
        items: bumped.body.order.items.map(
          (item: { id: string; lineAmount: string }) => ({
            id: item.id,
            lineAmount: item.lineAmount === "0" ? "500" : item.lineAmount,
          }),
        ),
      });
    expect(again.status).toBe(200);
    expect(again.body.order.status).toBe("ON_THE_WAY");
    expect(again.body.order.itemsSubtotal).toBe("11300");
    expect(again.body.order.customerTotal).toBe("17300");
    expect(again.body.order.deliveryFee).toBe("6000");
    const cancelled = await request(app)
      .post(`/orders/${created.body.order.id}/cancel`)
      .set("authorization", `Bearer ${admin}`)
      .send({ reason: "الزبون ألغى" });
    expect(cancelled.status).toBe(200);
    const locked = await request(app)
      .patch(`/orders/${created.body.order.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ purchases: "بعد الإلغاء" });
    expect(locked.status).toBe(409);
  });

  it("keeps the order when the broadcast throws", async () => {
    const admin = await token("admin");
    failPublish = true;
    try {
      const created = await request(app)
        .post("/orders")
        .set("authorization", `Bearer ${admin}`)
        .send(orderBody("المزة"));
      expect(created.status).toBe(201);
      const row = await prisma.order.findUnique({
        where: { id: created.body.order.id },
      });
      expect(row?.status).toBe("AVAILABLE");
    } finally {
      failPublish = false;
    }
  });

  it("emits the available preview only to the dispatch room", async () => {
    const httpServer = createServer();
    const io = attachRealtime(
      httpServer,
      ["http://127.0.0.1"],
      async (access) => {
        if (access === "available") {
          return {
            userId: "user-a",
            sessionId: "session-a",
            rooms: ["dispatch:available"],
          };
        }
        if (access === "outsider") {
          return {
            userId: "user-b",
            sessionId: "session-b",
            rooms: ["user:user-b"],
          };
        }
        if (access === "captain") {
          return {
            userId: "user-c",
            sessionId: "session-c",
            rooms: [`captain:${profiles.one ?? ""}`],
          };
        }
        if (access === "operations") {
          return {
            userId: "user-d",
            sessionId: "session-d",
            rooms: ["dispatch:operations"],
          };
        }
        return null;
      },
    );
    await new Promise<void>((resolve) => {
      httpServer.listen(0, "127.0.0.1", () => resolve());
    });
    const address = httpServer.address() as AddressInfo;
    const connect = (access: string) =>
      ioClient(`http://127.0.0.1:${address.port}`, {
        auth: { token: access },
        transports: ["websocket"],
        forceNew: true,
      });
    const insider = connect("available");
    const outsider = connect("outsider");
    const seen: unknown[] = [];
    const missed: unknown[] = [];
    try {
      await Promise.all([
        waitFor(insider, "connect"),
        waitFor(outsider, "connect"),
      ]);
      outsider.emit("join", "dispatch:available");
      insider.on("order.available.upserted", (payload: unknown) => {
        seen.push(payload);
      });
      outsider.on("order.available.upserted", (payload: unknown) => {
        missed.push(payload);
      });
      publishOrderEvent(io, {
        type: "order.available.upserted",
        preview: {
          orderId: "00000000-0000-4000-8000-000000000099",
          code: `D${run}`,
          areaLabel: "المزة",
          purchaseSummary: "حليب وخبز",
          itemCount: 1,
          deliveryFee: "20000",
          currencyCode: "SYP",
          availableAt: new Date().toISOString(),
        },
      });
      await waitUntil(() => seen.length === 1);
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(JSON.stringify(seen[0])).not.toContain("customer");
      expect(missed).toHaveLength(0);
      const captainRoom = connect("captain");
      const captainConnected = waitFor(captainRoom, "connect");
      const heard: unknown[] = [];
      const leaked: unknown[] = [];
      captainRoom.on("order.updated", (payload: unknown) => {
        heard.push(payload);
      });
      outsider.on("order.updated", (payload: unknown) => {
        leaked.push(payload);
      });
      await captainConnected;
      publishOrderEvent(io, {
        type: "order.updated",
        orderId: "00000000-0000-4000-8000-000000000099",
        captainId: profiles.one ?? "",
        code: `D${run}`,
        customerName: "زبون الاختبار",
        purchaseSummary: "حليب وخبز وبيض",
        repurchase: false,
        items: [
          {
            id: "00000000-0000-4000-8000-000000000011",
            description: "حليب وخبز وبيض",
            lineAmount: "0",
            quantity: 1,
          },
        ],
      });
      await waitUntil(() => heard.length === 1);
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(JSON.stringify(heard[0])).toContain("حليب وخبز وبيض");
      expect(JSON.stringify(heard[0])).toContain("زبون الاختبار");
      expect(leaked).toHaveLength(0);
      const operations = connect("operations");
      const operationsConnected = waitFor(operations, "connect");
      const statusEvents: unknown[] = [];
      const priceEvents: unknown[] = [];
      const missedLive: unknown[] = [];
      operations.on("order.status.changed", (payload: unknown) => {
        statusEvents.push(payload);
      });
      operations.on("order.priced", (payload: unknown) => {
        priceEvents.push(payload);
      });
      outsider.on("order.status.changed", (payload: unknown) => {
        missedLive.push(payload);
      });
      outsider.on("order.priced", (payload: unknown) => {
        missedLive.push(payload);
      });
      captainRoom.on("order.status.changed", (payload: unknown) => {
        statusEvents.push(payload);
      });
      captainRoom.on("order.priced", (payload: unknown) => {
        priceEvents.push(payload);
      });
      await operationsConnected;
      publishOrderEvent(io, {
        type: "order.status.changed",
        orderId: "00000000-0000-4000-8000-000000000099",
        captainId: profiles.one ?? "",
        fromStatus: "ON_THE_WAY",
        toStatus: "DELIVERED",
        at: new Date().toISOString(),
      });
      publishOrderEvent(io, {
        type: "order.priced",
        orderId: "00000000-0000-4000-8000-000000000099",
        captainId: profiles.one ?? "",
        code: `D${run}`,
        deliveryFee: "5000",
      });
      await waitUntil(() => statusEvents.length === 2 && priceEvents.length === 2);
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(missedLive).toHaveLength(0);
      captainRoom.close();
      operations.close();
    } finally {
      insider.close();
      outsider.close();
      io.close();
      await new Promise<void>((resolve, reject) => {
        httpServer.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it("lists the newest order first and matches the captain name", async () => {
    const admin = await token("admin");
    const older = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send({
        ...orderBody(`قاعة ${run} قديم`),
        purchases: `ترتيب ${run} قديم`,
      });
    expect(older.status).toBe(201);
    const newer = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send({
        ...orderBody(`قاعة ${run} جديد`),
        purchases: `ترتيب ${run} جديد`,
      });
    expect(newer.status).toBe(201);
    const captain = await token("one");
    const room = await request(app)
      .get("/orders/available")
      .query({ q: `قاعة ${run}`, pageSize: 20 })
      .set("authorization", `Bearer ${captain}`);
    expect(room.status).toBe(200);
    expect(room.body.orders.map((order: { areaLabel: string }) => order.areaLabel)).toEqual([
      `قاعة ${run} جديد`,
      `قاعة ${run} قديم`,
    ]);
    const one = await openDuty("one");
    const claimed = await request(app)
      .post(`/orders/${newer.body.order.id}/claim`)
      .set("authorization", `Bearer ${one}`);
    expect(claimed.status).toBe(200);
    const revised = await request(app)
      .patch(`/orders/${older.body.order.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ purchases: `ترتيب ${run} قديم عُدّل` });
    expect(revised.status).toBe(200);
    const listed = await request(app)
      .get("/orders")
      .query({ q: `ترتيب ${run}`, pageSize: 20 })
      .set("authorization", `Bearer ${admin}`);
    expect(listed.status).toBe(200);
    expect(listed.body.orders.map((order: { purchaseSummary: string }) => order.purchaseSummary)).toEqual([
      `ترتيب ${run} قديم عُدّل`,
      `ترتيب ${run} جديد`,
    ]);
    expect(listed.body.counts.AVAILABLE).toBeGreaterThanOrEqual(1);
    expect(listed.body.counts.ASSIGNED).toBeGreaterThanOrEqual(1);
    const buying = await request(app)
      .get("/orders")
      .query({
        q: `ترتيب ${run}`,
        status: "ASSIGNED,PICKING_UP,PICKED_UP",
        pageSize: 20,
      })
      .set("authorization", `Bearer ${admin}`);
    expect(buying.status).toBe(200);
    expect(buying.body.orders.map((order: { purchaseSummary: string }) => order.purchaseSummary)).toEqual([
      `ترتيب ${run} جديد`,
    ]);
    expect(buying.body.counts.AVAILABLE).toBe(listed.body.counts.AVAILABLE);
    const byCaptain = await request(app)
      .get("/orders")
      .query({ q: "one", pageSize: 20 })
      .set("authorization", `Bearer ${admin}`);
    expect(byCaptain.status).toBe(200);
    expect(
      byCaptain.body.orders.some((order: { id: string }) => order.id === newer.body.order.id),
    ).toBe(true);
    expect(
      byCaptain.body.orders.some((order: { id: string }) => order.id === older.body.order.id),
    ).toBe(false);
  });

  it("lists only orders created by the current user when mine=1", async () => {
    const admin = await token("admin");
    const controller = await token("controller");
    const mark = `خاصتي ${Date.now()}`;
    const mine = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${controller}`)
      .send(orderBody("حي المنسق", mark));
    expect(mine.status).toBe(201);
    const other = await request(app)
      .post("/orders")
      .set("authorization", `Bearer ${admin}`)
      .send(orderBody("حي الإدارة", `آخر ${mark}`));
    expect(other.status).toBe(201);
    const listed = await request(app)
      .get("/orders")
      .query({ mine: "1", q: mark, pageSize: 20 })
      .set("authorization", `Bearer ${controller}`);
    expect(listed.status).toBe(200);
    const ids = listed.body.orders.map((order: { id: string }) => order.id);
    expect(ids).toContain(mine.body.order.id);
    expect(ids).not.toContain(other.body.order.id);
  });
});

function waitFor(socket: Socket, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(event)), 3000);
    socket.once(event, () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function waitUntil(ready: () => boolean): Promise<void> {
  const started = Date.now();
  while (!ready()) {
    if (Date.now() - started > 3000) {
      throw new Error("timed out waiting for the socket event");
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
