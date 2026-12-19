import type { OrderStatus } from "./order-status.js";

export const ORDER_KINDS = ["INTERNAL", "EXTERNAL"] as const;
export type OrderKind = (typeof ORDER_KINDS)[number];

export const ORDER_KIND_LABELS: Record<OrderKind, string> = {
  INTERNAL: "داخلي",
  EXTERNAL: "خارجي",
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  DRAFT: "مسودة",
  AVAILABLE: "معلق",
  ASSIGNED: "جلب المشتريات",
  PICKING_UP: "جلب المشتريات",
  PICKED_UP: "جلب المشتريات",
  ON_THE_WAY: "في الطريق الى الزبون",
  DELIVERED: "تم التسليم",
  COMPLETED: "مكتمل",
  CANCELLED: "ملغى",
};

/** Minimum a captain needs in order to claim. No customer identity. */
export type OrderPreview = {
  orderId: string;
  code: string;
  areaLabel: string | null;
  purchaseSummary: string;
  itemCount: number;
  deliveryFee: string | null;
  currencyCode: "SYP";
  availableAt: string;
};

export type OrderItemView = {
  id: string;
  description: string;
  quantity: number;
  lineAmount: string;
};

export const MAX_PURCHASE_LINES = 40;
export const MAX_PURCHASE_LINE_LENGTH = 160;

/** Each non-empty line is one purchase item. Also splits legacy " · " joins. */
export function parsePurchaseLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .flatMap((line) => line.split(/\s*·\s*/))
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function summarizePurchases(
  items: readonly { description: string }[],
): string {
  return items.map((item) => item.description).join(" · ");
}

export type OrderTimelineEntry = {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  at: string;
  actorName: string;
  note: string | null;
};

export type OrderDetail = {
  id: string;
  code: string;
  status: OrderStatus;
  kind: OrderKind;
  stopCount: number;
  externalBaseFee: string | null;
  customerName: string | null;
  customerPhone: string;
  areaLabel: string | null;
  addressLine: string | null;
  customerLatitude: string | null;
  customerLongitude: string | null;
  hasReceipt: boolean;
  internalNotes: string | null;
  itemCount: number;
  items: OrderItemView[];
  itemsSubtotal: string | null;
  deliveryFee: string | null;
  waitMinutes: number;
  waitFee: string | null;
  customerTotal: string | null;
  commissionRate: string | null;
  commissionAmount: string | null;
  captainDeliveryEarning: string | null;
  currencyCode: "SYP";
  assignedCaptainId: string | null;
  assignedCaptainName: string | null;
  availableAt: string | null;
  cancelReason: string | null;
  invoiceSent: boolean;
  invoiceSentAt: string | null;
  timeline: OrderTimelineEntry[];
};

export type OrderListItem = {
  id: string;
  code: string;
  status: OrderStatus;
  kind: OrderKind;
  stopCount: number;
  externalBaseFee: string | null;
  customerName: string | null;
  customerPhone: string;
  purchaseSummary: string;
  items: OrderItemView[];
  areaLabel: string | null;
  deliveryFee: string | null;
  waitMinutes: number;
  waitFee: string | null;
  customerTotal: string | null;
  currencyCode: "SYP";
  assignedCaptainName: string | null;
  createdAt: string;
  invoiceSent: boolean;
  invoiceSentAt: string | null;
};
