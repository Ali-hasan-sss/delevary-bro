import type { AuthUser } from "@delivery/shared";
import type { Server } from "socket.io";
import type { PrismaClient } from "../generated/prisma/index.js";
import type { OrderEvent } from "../orders/service.js";

export async function roomsFor(
  prisma: PrismaClient,
  user: AuthUser,
): Promise<string[]> {
  const rooms = new Set<string>([`user:${user.id}`]);
  if (user.permissions.includes("dispatch.read")) {
    rooms.add("dispatch:available");
    rooms.add("dispatch:operations");
  }
  if (user.permissions.includes("orders.claim")) {
    const profile = await prisma.captainProfile.findUnique({
      where: { userId: user.id },
      include: { user: true },
    });
    if (profile) {
      rooms.add(`captain:${profile.id}`);
      if (profile.user.status === "ACTIVE") {
        rooms.add("dispatch:available");
      }
    }
  }
  return [...rooms];
}

export function publishOrderEvent(io: Server, event: OrderEvent): void {
  switch (event.type) {
    case "order.available.upserted":
      io.to("dispatch:available").emit(event.type, event.preview);
      return;
    case "order.available.removed":
      io.to("dispatch:available").emit(event.type, { orderId: event.orderId });
      return;
    case "order.assigned":
      io.to(`captain:${event.captainId}`)
        .to("dispatch:operations")
        .emit(event.type, {
          orderId: event.orderId,
          captainId: event.captainId,
          assignedAt: event.assignedAt,
        });
      return;
    case "order.assignment.lost":
      io.to(`captain:${event.captainId}`).emit(event.type, {
        orderId: event.orderId,
        captainId: event.captainId,
      });
      return;
    case "order.status.changed":
      io.to("dispatch:operations")
        .to(event.captainId ? `captain:${event.captainId}` : "dispatch:operations")
        .emit(event.type, {
          orderId: event.orderId,
          captainId: event.captainId,
          fromStatus: event.fromStatus,
          toStatus: event.toStatus,
          at: event.at,
        });
      return;
    case "order.released":
      io.to(`captain:${event.captainId}`)
        .to("dispatch:operations")
        .emit(event.type, {
          orderId: event.orderId,
          captainId: event.captainId,
        });
      return;
    case "order.updated":
      io.to(`captain:${event.captainId}`)
        .to("dispatch:operations")
        .emit(event.type, {
          orderId: event.orderId,
          captainId: event.captainId,
          code: event.code,
          customerName: event.customerName,
          purchaseSummary: event.purchaseSummary,
          repurchase: event.repurchase,
          items: event.items,
        });
      return;
    case "order.priced":
      io.to(`captain:${event.captainId}`)
        .to("dispatch:operations")
        .emit(event.type, {
          orderId: event.orderId,
          captainId: event.captainId,
          code: event.code,
          deliveryFee: event.deliveryFee,
        });
      return;
    default: {
      const neverEvent: never = event;
      return neverEvent;
    }
  }
}
