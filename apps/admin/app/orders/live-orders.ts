"use client";

import { ORDER_STATUSES, type OrderListItem, type OrderStatus } from "@delivery/shared";
import { io, type Socket } from "socket.io-client";
import { useEffect, useRef } from "react";

type LivePatch =
  | { kind: "status"; orderId: string; fromStatus: OrderStatus; toStatus: OrderStatus }
  | { kind: "fee"; orderId: string; deliveryFee: string }
  | {
      kind: "text";
      orderId: string;
      purchaseSummary: string;
      repurchase: boolean;
      items?: OrderListItem["items"];
    }
  | { kind: "assigned"; orderId: string }
  | { kind: "released"; orderId: string };

const statuses = new Set<string>(ORDER_STATUSES);

export function applyLivePatch(
  rows: OrderListItem[],
  counts: Record<string, number>,
  query: { q: string; status: string },
  patch: LivePatch,
): { rows: OrderListItem[]; counts: Record<string, number> } {
  if (patch.kind === "fee") {
    return {
      rows: rows.map((order) =>
        order.id === patch.orderId
          ? { ...order, deliveryFee: patch.deliveryFee, customerTotal: patch.deliveryFee }
          : order,
      ),
      counts,
    };
  }
  if (patch.kind === "text" && !patch.repurchase) {
    return {
      rows: rows.map((order) =>
        order.id === patch.orderId
          ? {
              ...order,
              purchaseSummary: patch.purchaseSummary,
              ...(patch.items ? { items: patch.items } : {}),
            }
          : order,
      ),
      counts,
    };
  }
  const found = rows.find((order) => order.id === patch.orderId);
  const nextStatus = statusOf(patch);
  const previous = found?.status ?? (query.q ? null : fromOf(patch));
  const nextCounts =
    previous && nextStatus && previous !== nextStatus
      ? shift(counts, previous, nextStatus)
      : counts;
  if (!found || !nextStatus) {
    return { rows, counts: nextCounts };
  }
  if (!visible(query.status, nextStatus)) {
    return { rows: rows.filter((order) => order.id !== found.id), counts: nextCounts };
  }
  return {
    rows: rows.map((order) =>
      order.id === found.id ? rewrite(order, patch, nextStatus) : order,
    ),
    counts: nextCounts,
  };
}

export function useOrderFeed(
  socketUrl: string,
  onPatch: (patch: LivePatch) => void,
): void {
  const onPatchRef = useRef(onPatch);
  onPatchRef.current = onPatch;
  useEffect(() => {
    let socket: Socket | null = null;
    let closed = false;
    socket = io(socketUrl, {
      reconnection: true,
      auth: (done) => {
        void fetch("/api/session/access")
          .then((response) => (response.ok ? response.json() : null))
          .then((body: unknown) => {
            if (closed) {
              return;
            }
            const token =
              body &&
              typeof body === "object" &&
              "accessToken" in body &&
              typeof body.accessToken === "string"
                ? body.accessToken
                : "";
            done({ token });
          })
          .catch(() => {
            if (!closed) {
              done({ token: "" });
            }
          });
      },
    });
    const emit = (patch: LivePatch | null) => {
      if (patch) {
        onPatchRef.current(patch);
      }
    };
    socket.on("order.status.changed", (payload: unknown) => emit(readStatus(payload)));
    socket.on("order.priced", (payload: unknown) => emit(readFee(payload)));
    socket.on("order.updated", (payload: unknown) => emit(readText(payload)));
    socket.on("order.assigned", (payload: unknown) => emit(readId(payload, "assigned")));
    socket.on("order.released", (payload: unknown) => emit(readId(payload, "released")));
    return () => {
      closed = true;
      socket?.close();
    };
  }, [socketUrl]);
}

function statusOf(patch: LivePatch): OrderStatus | null {
  if (patch.kind === "status") {
    return patch.toStatus;
  }
  if (patch.kind === "text") {
    return patch.repurchase ? "ASSIGNED" : null;
  }
  if (patch.kind === "assigned") {
    return "ASSIGNED";
  }
  if (patch.kind === "released") {
    return "AVAILABLE";
  }
  return null;
}

function fromOf(patch: LivePatch): OrderStatus | null {
  if (patch.kind === "status") {
    return patch.fromStatus;
  }
  if (patch.kind === "assigned") {
    return "AVAILABLE";
  }
  if (patch.kind === "released") {
    return "ASSIGNED";
  }
  return null;
}

function rewrite(order: OrderListItem, patch: LivePatch, status: OrderStatus): OrderListItem {
  if (patch.kind === "text") {
    return {
      ...order,
      status,
      purchaseSummary: patch.purchaseSummary,
      ...(patch.items ? { items: patch.items } : {}),
    };
  }
  if (patch.kind === "released") {
    return { ...order, status, assignedCaptainName: null };
  }
  return { ...order, status };
}

function visible(filter: string, status: OrderStatus): boolean {
  if (!filter) {
    return true;
  }
  return filter.split(",").includes(status);
}

function shift(
  counts: Record<string, number>,
  from: string,
  to: string,
): Record<string, number> {
  return {
    ...counts,
    [from]: Math.max(0, (counts[from] ?? 0) - 1),
    [to]: (counts[to] ?? 0) + 1,
  };
}

function readStatus(payload: unknown): LivePatch | null {
  const record = recordOf(payload);
  if (!record || typeof record.orderId !== "string") {
    return null;
  }
  if (!isStatus(record.fromStatus) || !isStatus(record.toStatus)) {
    return null;
  }
  return {
    kind: "status",
    orderId: record.orderId,
    fromStatus: record.fromStatus,
    toStatus: record.toStatus,
  };
}

function readFee(payload: unknown): LivePatch | null {
  const record = recordOf(payload);
  if (
    !record ||
    typeof record.orderId !== "string" ||
    typeof record.deliveryFee !== "string"
  ) {
    return null;
  }
  return { kind: "fee", orderId: record.orderId, deliveryFee: record.deliveryFee };
}

function readText(payload: unknown): LivePatch | null {
  const record = recordOf(payload);
  if (
    !record ||
    typeof record.orderId !== "string" ||
    typeof record.purchaseSummary !== "string"
  ) {
    return null;
  }
  const items = readItems(record.items);
  return {
    kind: "text",
    orderId: record.orderId,
    purchaseSummary: record.purchaseSummary,
    repurchase: record.repurchase === true,
    ...(items ? { items } : {}),
  };
}

function readItems(value: unknown): OrderListItem["items"] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const items: OrderListItem["items"] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") {
      return null;
    }
    const item = entry as Record<string, unknown>;
    if (
      typeof item.id !== "string" ||
      typeof item.description !== "string" ||
      typeof item.lineAmount !== "string"
    ) {
      return null;
    }
    items.push({
      id: item.id,
      description: item.description,
      quantity: typeof item.quantity === "number" ? item.quantity : 1,
      lineAmount: item.lineAmount,
    });
  }
  return items.length > 0 ? items : null;
}

function readId(payload: unknown, kind: "assigned" | "released"): LivePatch | null {
  const record = recordOf(payload);
  if (!record || typeof record.orderId !== "string") {
    return null;
  }
  return { kind, orderId: record.orderId };
}

function recordOf(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  return payload as Record<string, unknown>;
}

function isStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && statuses.has(value);
}
