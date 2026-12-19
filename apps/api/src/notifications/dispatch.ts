import type { PrismaClient } from "../generated/prisma/index.js";
import type { OrderEvent } from "../orders/service.js";
import { sendPush } from "./push.js";

export async function dispatchPush(
  prisma: PrismaClient,
  event: OrderEvent,
): Promise<void> {
  if (event.type === "order.available.upserted" && event.announce) {
    const captains = await prisma.captainProfile.findMany({
      where: {
        availability: "AVAILABLE",
        user: { status: "ACTIVE" },
      },
      select: { userId: true },
    });
    const area = event.preview.areaLabel?.trim();
    await sendPush(
      prisma,
      captains.map((captain) => captain.userId),
      {
        title: "طلب جديد",
        body: area
          ? `${event.preview.code} في ${area}`
          : event.preview.code,
        sound: "notifi.mp3",
        priority: "high",
        channelId: "orders",
        data: { type: "new-order", orderId: event.preview.orderId },
      },
    );
    return;
  }

  if (event.type === "order.assigned") {
    const captain = await prisma.captainProfile.findUnique({
      where: { id: event.captainId },
      select: { userId: true },
    });
    const order = await prisma.order.findUnique({
      where: { id: event.orderId },
      select: { code: true },
    });
    if (!captain || !order) {
      return;
    }
    await sendPush(prisma, [captain.userId], {
      title: "أُسند إليك طلب",
      body: order.code,
      sound: "notifi.mp3",
      priority: "high",
      channelId: "orders",
      data: { type: "assigned", orderId: event.orderId },
    });
    return;
  }

  if (
    event.type === "order.status.changed" &&
    event.toStatus === "DELIVERED"
  ) {
    const order = await prisma.order.findUnique({
      where: { id: event.orderId },
      select: { code: true, invoiceSentAt: true },
    });
    if (!order || order.invoiceSentAt) {
      return;
    }
    const coordinators = await prisma.user.findMany({
      where: {
        status: "ACTIVE",
        roleLinks: { some: { role: { key: "CONTROLLER" } } },
      },
      select: { id: true },
    });
    await sendPush(
      prisma,
      coordinators.map((user) => user.id),
      {
        title: "طلب بحاجة فاتورة",
        body: order.code,
        sound: "notifi.mp3",
        priority: "high",
        channelId: "orders",
        data: { type: "needs-invoice", orderId: event.orderId },
      },
    );
    return;
  }

  if (event.type === "order.updated") {
    await prisma.captainPurchaseNotice.upsert({
      where: {
        orderId_captainId: {
          orderId: event.orderId,
          captainId: event.captainId,
        },
      },
      create: {
        orderId: event.orderId,
        captainId: event.captainId,
      },
      update: { seenAt: null },
    });
    const captain = await prisma.captainProfile.findUnique({
      where: { id: event.captainId },
      select: { userId: true },
    });
    if (!captain) {
      return;
    }
    const who = event.customerName?.trim() || event.code;
    await sendPush(prisma, [captain.userId], {
      title: "تعديل مشتريات",
      body: who,
      sound: "ringtone.mp3",
      priority: "high",
      channelId: "purchase-edits",
      data: { type: "purchase-edit", orderId: event.orderId },
    });
  }
}
