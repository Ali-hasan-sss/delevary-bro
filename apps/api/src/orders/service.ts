import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  ACTIVE_ORDER_STATUSES,
  CAPTAIN_ORDER_STATUSES,
  BASE_COMMISSION_RULE,
  COMPANY_SETTINGS_ID,
  CURRENCY,
  MAX_PURCHASE_LINE_LENGTH,
  MAX_PURCHASE_LINES,
  MoneyInputError,
  NEXT_ORDER_STATUS,
  ORDER_KINDS,
  ORDER_STATUSES,
  calculateCommission,
  deliveryCommissionBase,
  claimBlock,
  customerTotal,
  deliveryFeeFromStops,
  waitingCharge,
  normalizePhone,
  pageWindow,
  parsePurchaseLines,
  sumAmounts,
  summarizePurchases,
  type AuthUser,
  type OrderDetail,
  type OrderKind,
  type OrderListItem,
  type OrderPreview,
  type OrderStatus,
  type PageMeta,
  type PageQuery,
} from "@delivery/shared";
import { Prisma, type PrismaClient } from "../generated/prisma/index.js";
import {
  CustomerError,
  ensureCustomerForOrder,
} from "../customers/service.js";

const detailInclude = {
  items: { orderBy: { sortOrder: "asc" as const } },
  currentSnapshot: true,
  customerAddress: {
    select: { latitude: true, longitude: true },
  },
  assignedCaptain: { include: { user: { select: { displayName: true } } } },
  statusChanges: {
    orderBy: { createdAt: "asc" as const },
    include: { actor: { select: { displayName: true } } },
  },
} satisfies Prisma.OrderInclude;

type DetailRow = Prisma.OrderGetPayload<{ include: typeof detailInclude }>;

const REVISABLE: readonly OrderStatus[] = [
  "AVAILABLE",
  "ASSIGNED",
  "PICKING_UP",
  "PICKED_UP",
  "ON_THE_WAY",
];

const CANCELLABLE: readonly OrderStatus[] = [
  "DRAFT",
  "AVAILABLE",
  "ASSIGNED",
  "PICKING_UP",
  "PICKED_UP",
  "ON_THE_WAY",
  "DELIVERED",
];

export class OrderError extends Error {
  readonly code:
    | "not_found"
    | "invalid_order"
    | "claim_lost"
    | "at_capacity"
    | "claim_blocked"
    | "not_assignee"
    | "invalid_transition"
    | "completion_blocked"
    | "financial_lock"
    | "insufficient_balance"
    | "idempotency_conflict";

  constructor(code: OrderError["code"], message: string) {
    super(message);
    this.name = "OrderError";
    this.code = code;
  }
}

export function orderStatus(code: OrderError["code"]): number {
  switch (code) {
    case "not_found":
      return 404;
    case "invalid_order":
    case "insufficient_balance":
      return 400;
    case "claim_blocked":
    case "not_assignee":
      return 403;
    default:
      return 409;
  }
}

export type OrderEvent =
  | {
      type: "order.available.upserted";
      preview: OrderPreview;
      announce?: boolean;
    }
  | { type: "order.available.removed"; orderId: string }
  | {
      type: "order.assigned";
      orderId: string;
      captainId: string;
      assignedAt: string;
    }
  | { type: "order.assignment.lost"; orderId: string; captainId: string }
  | {
      type: "order.status.changed";
      orderId: string;
      captainId: string | null;
      fromStatus: OrderStatus;
      toStatus: OrderStatus;
      at: string;
    }
  | { type: "order.released"; orderId: string; captainId: string }
  | {
      type: "order.updated";
      orderId: string;
      captainId: string;
      code: string;
      customerName: string | null;
      purchaseSummary: string;
      repurchase: boolean;
      items: Array<{ id: string; description: string; lineAmount: string; quantity: number }>;
    }
  | {
      type: "order.priced";
      orderId: string;
      captainId: string;
      code: string;
      deliveryFee: string;
    };

export type CreateOrderInput = {
  customerName?: string | null;
  customerPhone: string;
  customerId?: string | null;
  customerAddressId?: string | null;
  purchases?: string;
  purchasePlace?: string | null;
  addressLine?: string | null;
  internalNotes?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  kind: OrderKind;
  stopCount: number;
  externalBaseFee?: string | null;
};

export type ReviseOrderInput = {
  purchases?: string;
  stopCount?: number;
  externalBaseFee?: string | null;
  waitMinutes?: number;
};

export type CompletePurchaseInput = {
  items: Array<{
    id?: string;
    description?: string;
    lineAmount: string;
  }>;
};

const RECEIPT_TYPES = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

function receiptsDir(): string {
  return resolve(process.cwd(), "data", "receipts");
}

function receiptFile(orderId: string): string {
  return resolve(receiptsDir(), orderId);
}

function imageKind(bytes: Buffer): keyof typeof RECEIPT_TYPES | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export type OrderListQuery = PageQuery & {
  q?: string;
  status?: OrderStatus[];
  createdById?: string;
  /** When set, filter by whether the customer invoice was sent. */
  invoiceSent?: boolean;
};

export type OrderStatusCounts = Record<OrderStatus, number>;

function blank(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

function pounds(value: { toFixed: (digits: number) => string }): string {
  return value.toFixed(0);
}

function uniqueTarget(error: Prisma.PrismaClientKnownRequestError): string {
  const target = error.meta?.target;
  if (Array.isArray(target)) {
    return target.join(",");
  }
  return typeof target === "string" ? target : "";
}

function isUnique(error: unknown, fragment: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    uniqueTarget(error).includes(fragment)
  );
}

function nextCode(now: Date): string {
  const year = String(now.getUTCFullYear()).slice(2);
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  return `D${year}${month}${day}${randomBytes(4).toString("hex")}`;
}

function previewOf(order: DetailRow): OrderPreview {
  if (!order.availableAt) {
    throw new OrderError("invalid_order", "الطلب المتاح بلا وقت جاهزية");
  }
  return {
    orderId: order.id,
    code: order.code,
    areaLabel: order.areaLabel,
    purchaseSummary: summarizePurchases(order.items),
    itemCount: order.items.length,
    deliveryFee: order.currentSnapshot ? pounds(order.currentSnapshot.deliveryFee) : null,
    currencyCode: "SYP",
    availableAt: order.availableAt.toISOString(),
  };
}

function detailOf(order: DetailRow): OrderDetail {
  const snapshot = order.currentSnapshot;
  return {
    id: order.id,
    code: order.code,
    status: order.status,
    kind: order.kind,
    stopCount: order.stopCount,
    externalBaseFee: order.externalBaseFee ? pounds(order.externalBaseFee) : null,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    areaLabel: order.areaLabel,
    addressLine: order.addressLine,
    customerLatitude:
      order.customerLatitude?.toFixed(6) ??
      order.customerAddress?.latitude?.toFixed(6) ??
      null,
    customerLongitude:
      order.customerLongitude?.toFixed(6) ??
      order.customerAddress?.longitude?.toFixed(6) ??
      null,
    hasReceipt: order.receiptCapturedAt !== null,
    internalNotes: order.internalNotes,
    itemCount: order.items.length,
    items: order.items.map((item) => ({
      id: item.id,
      description: item.description,
      quantity: item.quantity,
      lineAmount: pounds(item.lineAmount),
    })),
    itemsSubtotal: snapshot ? pounds(snapshot.itemsSubtotal) : null,
    deliveryFee: snapshot ? pounds(snapshot.deliveryFee) : null,
    waitMinutes: order.waitMinutes,
    waitFee: snapshot ? pounds(snapshot.waitFee) : null,
    customerTotal: snapshot ? pounds(snapshot.customerTotal) : null,
    commissionRate: snapshot ? snapshot.commissionRate.toFixed(6) : null,
    commissionAmount: snapshot ? pounds(snapshot.commissionAmount) : null,
    captainDeliveryEarning: snapshot ? pounds(snapshot.captainDeliveryEarning) : null,
    currencyCode: "SYP",
    assignedCaptainId: order.assignedCaptainId,
    assignedCaptainName: order.assignedCaptain?.user.displayName ?? null,
    availableAt: order.availableAt?.toISOString() ?? null,
    cancelReason: order.cancelReason,
    invoiceSent: order.invoiceSentAt !== null,
    invoiceSentAt: order.invoiceSentAt?.toISOString() ?? null,
    timeline: order.statusChanges.map((change) => ({
      fromStatus: change.fromStatus,
      toStatus: change.toStatus,
      at: change.createdAt.toISOString(),
      actorName: change.actor.displayName,
      note: change.note,
    })),
  };
}

const listInclude = {
  currentSnapshot: true,
  items: { orderBy: { sortOrder: "asc" as const } },
  assignedCaptain: { include: { user: { select: { displayName: true } } } },
} satisfies Prisma.OrderInclude;

function listItemOf(
  order: Prisma.OrderGetPayload<{ include: typeof listInclude }>,
): OrderListItem {
  const snapshot = order.currentSnapshot;
  const items = order.items.map((item) => ({
    id: item.id,
    description: item.description,
    quantity: item.quantity,
    lineAmount: pounds(item.lineAmount),
  }));
  return {
    id: order.id,
    code: order.code,
    status: order.status,
    kind: order.kind,
    stopCount: order.stopCount,
    externalBaseFee: order.externalBaseFee ? pounds(order.externalBaseFee) : null,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    purchaseSummary: summarizePurchases(items),
    items,
    areaLabel: order.areaLabel,
    deliveryFee: snapshot ? pounds(snapshot.deliveryFee) : null,
    waitMinutes: order.waitMinutes,
    waitFee: snapshot ? pounds(snapshot.waitFee) : null,
    customerTotal: snapshot ? pounds(snapshot.customerTotal) : null,
    currencyCode: "SYP",
    assignedCaptainName: order.assignedCaptain?.user.displayName ?? null,
    createdAt: order.createdAt.toISOString(),
    invoiceSent: order.invoiceSentAt !== null,
    invoiceSentAt: order.invoiceSentAt?.toISOString() ?? null,
  };
}

function purchaseLinesOf(
  text: string,
  options?: { allowEmpty?: boolean },
): string[] {
  const lines = parsePurchaseLines(text);
  if (lines.length < 1 && !options?.allowEmpty) {
    throw new OrderError("invalid_order", "اكتب المشتريات");
  }
  if (lines.length > MAX_PURCHASE_LINES) {
    throw new OrderError(
      "invalid_order",
      `عدد البنود حتى ${MAX_PURCHASE_LINES}`,
    );
  }
  for (const line of lines) {
    if (line.length > MAX_PURCHASE_LINE_LENGTH) {
      throw new OrderError(
        "invalid_order",
        `كل بند حتى ${MAX_PURCHASE_LINE_LENGTH} حرفًا`,
      );
    }
  }
  return lines;
}

function linesChanged(
  current: readonly { description: string }[],
  next: readonly string[],
): boolean {
  if (current.length !== next.length) {
    return true;
  }
  return current.some((item, index) => item.description !== next[index]);
}

/** Keep prior prices for descriptions that remain; new lines start at 0. */
function carryLineAmounts(
  previous: readonly { description: string; lineAmount: { toFixed: (digits: number) => string } }[],
  lines: readonly string[],
): string[] {
  const queues = new Map<string, string[]>();
  for (const item of previous) {
    const parts = parsePurchaseLines(item.description);
    const amount = pounds(item.lineAmount);
    if (parts.length <= 1) {
      const key = parts[0] ?? item.description;
      const list = queues.get(key) ?? [];
      list.push(amount);
      queues.set(key, list);
      continue;
    }
    // Legacy joined row: keep the amount on the first part only.
    parts.forEach((part, index) => {
      const list = queues.get(part) ?? [];
      list.push(index === 0 ? amount : "0");
      queues.set(part, list);
    });
  }
  return lines.map((description) => {
    const list = queues.get(description);
    if (list && list.length > 0) {
      return list.shift() ?? "0";
    }
    return "0";
  });
}

function feeOf(
  kind: OrderKind,
  stopCount: number,
  externalBaseFee: string | null,
  orderBaseFee: string,
  stopFee: string,
): string {
  if (!Number.isInteger(stopCount) || stopCount < 1 || stopCount > 100) {
    throw new OrderError("invalid_order", "عدد نقاط التوقف من 1 إلى 100");
  }
  const base = kind === "INTERNAL" ? orderBaseFee : externalBaseFee;
  if (!base) {
    throw new OrderError("invalid_order", "حدد السعر الأساسي للطلب الخارجي");
  }
  try {
    return deliveryFeeFromStops(base, stopCount, stopFee);
  } catch (error) {
    if (error instanceof MoneyInputError) {
      throw new OrderError("invalid_order", "تحقق من تسعير التوصيل");
    }
    throw error;
  }
}

export function createOrdersService(deps: {
  prisma: PrismaClient;
  publish?: (event: OrderEvent) => void;
  recordPurchaseExpense?: (input: {
    tx: Prisma.TransactionClient;
    actorId: string;
    captainId: string;
    orderId: string;
    amount: string;
  }) => Promise<{ movementId: string | null }>;
  reversePurchaseExpense?: (input: {
    tx: Prisma.TransactionClient;
    actorId: string;
    captainId: string;
    orderId: string;
    purchaseId: string;
    movementId: string | null;
    amount: string;
  }) => Promise<void>;
}) {
  const { prisma } = deps;

  function publish(event: OrderEvent): void {
    if (!deps.publish) {
      return;
    }
    try {
      deps.publish(event);
    } catch {
      // A failed broadcast must not undo the committed order.
    }
  }

  async function load(orderId: string): Promise<DetailRow | null> {
    return prisma.order.findUnique({
      where: { id: orderId },
      include: detailInclude,
    });
  }

  async function requireDetail(orderId: string): Promise<OrderDetail> {
    const order = await load(orderId);
    if (!order) {
      throw new OrderError("not_found", "الطلب غير موجود");
    }
    return detailOf(order);
  }

  async function lockOrder(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<void> {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = CAST(${orderId} AS uuid) FOR UPDATE`;
  }

  async function lockCaptain(
    tx: Prisma.TransactionClient,
    captainId: string,
  ): Promise<void> {
    await tx.$queryRaw`SELECT id FROM captain_profiles WHERE id = CAST(${captainId} AS uuid) FOR UPDATE`;
  }

  return {
    async create(actor: AuthUser, input: CreateOrderInput): Promise<OrderDetail> {
      const phone = normalizePhone(input.customerPhone);
      if (!phone) {
        throw new OrderError("invalid_order", "رقم الهاتف غير صالح");
      }
      const lines = purchaseLinesOf(input.purchases ?? "", {
        allowEmpty: true,
      });
      if (!(ORDER_KINDS as readonly string[]).includes(input.kind)) {
        throw new OrderError("invalid_order", "نوع الطلب غير صالح");
      }
      const externalBaseFee =
        input.kind === "EXTERNAL" ? blank(input.externalBaseFee) : null;
      if (input.kind === "EXTERNAL" && !externalBaseFee) {
        throw new OrderError("invalid_order", "حدد السعر الأساسي للطلب الخارجي");
      }
      let latitude = input.latitude ?? null;
      let longitude = input.longitude ?? null;
      if (
        latitude === null &&
        longitude === null &&
        input.customerAddressId
      ) {
        const savedAddress = await prisma.customerAddress.findFirst({
          where: { id: input.customerAddressId },
          select: { latitude: true, longitude: true },
        });
        if (
          savedAddress?.latitude != null &&
          savedAddress?.longitude != null
        ) {
          latitude = savedAddress.latitude.toNumber();
          longitude = savedAddress.longitude.toNumber();
        }
      }
      if ((latitude === null) !== (longitude === null)) {
        throw new OrderError("invalid_order", "حدد الموقع على الخريطة أو اتركه فارغًا");
      }
      if (
        latitude !== null &&
        longitude !== null &&
        (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180)
      ) {
        throw new OrderError("invalid_order", "الموقع خارج النطاق");
      }
      const settings = await prisma.companySettings.findUnique({
        where: { id: COMPANY_SETTINGS_ID },
      });
      if (!settings) {
        throw new OrderError("not_found", "إعدادات الشركة غير موجودة");
      }
      const rate = settings.commissionRate.toFixed(6);
      const deliveryFee = feeOf(
        input.kind,
        input.stopCount,
        externalBaseFee,
        pounds(settings.orderBaseFee),
        pounds(settings.stopFee),
      );
      const amounts = calculateCommission(
        deliveryCommissionBase(deliveryFee, "0"),
        rate,
      );
      const total = customerTotal("0", deliveryFee);
      const text = {
        customerName: blank(input.customerName),
        areaLabel: blank(input.purchasePlace),
        addressLine: blank(input.addressLine),
        internalNotes: blank(input.internalNotes),
      };

      let orderId = "";
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const now = new Date();
        try {
          orderId = await prisma.$transaction(async (tx) => {
            let linked: {
              customerId: string;
              customerAddressId: string | null;
            };
            try {
              linked = await ensureCustomerForOrder(tx, {
                actorId: actor.id,
                phone,
                name: text.customerName,
                areaLabel: text.addressLine
                  ? text.addressLine.trim().split(/\s+/).filter(Boolean)[0] ??
                    null
                  : text.areaLabel,
                addressLine: text.addressLine,
                addressLabel: text.addressLine ? "المنزل" : null,
                latitude,
                longitude,
                customerId: input.customerId,
                customerAddressId: input.customerAddressId,
              });
            } catch (error) {
              if (error instanceof CustomerError) {
                throw new OrderError("invalid_order", error.message);
              }
              throw error;
            }
            const created = await tx.order.create({
              data: {
                code: nextCode(now),
                status: "AVAILABLE",
                kind: input.kind,
                stopCount: input.stopCount,
                externalBaseFee,
                customerName: text.customerName,
                customerPhone: phone,
                customerId: linked.customerId,
                customerAddressId: linked.customerAddressId,
                areaLabel: text.areaLabel,
                addressLine: text.addressLine,
                customerLatitude: latitude === null ? null : latitude.toFixed(6),
                customerLongitude: longitude === null ? null : longitude.toFixed(6),
                internalNotes: text.internalNotes,
                availableAt: now,
                createdById: actor.id,
              },
            });
            if (lines.length > 0) {
              await tx.orderItem.createMany({
                data: lines.map((description, sortOrder) => ({
                  orderId: created.id,
                  description,
                  quantity: 1,
                  lineAmount: "0",
                  sortOrder,
                })),
              });
            }
            const snapshot = await tx.orderFinancialSnapshot.create({
              data: {
                orderId: created.id,
                sequence: 1,
                currencyCode: CURRENCY.code,
                itemsSubtotal: "0",
                waitFee: "0",
                deliveryFee,
                customerTotal: total,
                commissionRate: rate,
                commissionAmount: amounts.commission,
                captainDeliveryEarning: amounts.captainDeliveryEarning,
                commissionRuleId: BASE_COMMISSION_RULE.id,
                capturedById: actor.id,
                capturedAt: now,
              },
            });
            await tx.order.update({
              where: { id: created.id },
              data: { currentSnapshotId: snapshot.id },
            });
            await tx.orderStatusChange.create({
              data: {
                orderId: created.id,
                fromStatus: null,
                toStatus: "AVAILABLE",
                actorId: actor.id,
              },
            });
            await tx.auditEvent.create({
              data: {
                actorId: actor.id,
                action: "order.created",
                entityType: "order",
                entityId: created.id,
                metadata: {
                  code: created.code,
                  kind: input.kind,
                  stopCount: input.stopCount,
                  deliveryFee,
                  itemCount: lines.length,
                },
              },
            });
            return created.id;
          });
          break;
        } catch (error) {
          if (attempt < 2 && isUnique(error, "code")) {
            continue;
          }
          throw error;
        }
      }

      const detail = await requireDetail(orderId);
      publish({
        type: "order.available.upserted",
        announce: true,
        preview: {
          orderId: detail.id,
          code: detail.code,
          areaLabel: detail.areaLabel,
          purchaseSummary: summarizePurchases(detail.items),
          itemCount: detail.itemCount,
          deliveryFee: detail.deliveryFee,
          currencyCode: "SYP",
          availableAt: detail.availableAt ?? new Date().toISOString(),
        },
      });
      return detail;
    },

    async revise(
      actor: AuthUser,
      orderId: string,
      input: ReviseOrderInput,
    ): Promise<OrderDetail> {
      let lines: string[] = [];
      const settings = await prisma.companySettings.findUnique({
        where: { id: COMPANY_SETTINGS_ID },
      });
      if (!settings) {
        throw new OrderError("not_found", "إعدادات الشركة غير موجودة");
      }
      const result = await prisma.$transaction(async (tx) => {
        await lockOrder(tx, orderId);
        const order = await tx.order.findUnique({
          where: { id: orderId },
          include: {
            items: { orderBy: { sortOrder: "asc" } },
            currentSnapshot: true,
            snapshots: { select: { sequence: true }, orderBy: { sequence: "desc" }, take: 1 },
          },
        });
        if (!order) {
          throw new OrderError("not_found", "الطلب غير موجود");
        }
        lines =
          input.purchases === undefined
            ? order.items.map((item) => item.description)
            : purchaseLinesOf(input.purchases, { allowEmpty: true });
        // Rate is frozen on the order; settings changes apply to new orders only.
        const rate = order.currentSnapshot
          ? order.currentSnapshot.commissionRate.toFixed(6)
          : settings.commissionRate.toFixed(6);
        const nextStops = input.stopCount ?? order.stopCount;
        let nextExternal = order.externalBaseFee
          ? pounds(order.externalBaseFee)
          : null;
        if (order.kind === "EXTERNAL" && input.externalBaseFee !== undefined) {
          nextExternal = blank(input.externalBaseFee);
          if (!nextExternal) {
            throw new OrderError("invalid_order", "حدد السعر الأساسي للطلب الخارجي");
          }
        }
        const nextWait = input.waitMinutes ?? order.waitMinutes;
        if (!Number.isInteger(nextWait) || nextWait < 0 || nextWait > 1440) {
          throw new OrderError(
            "invalid_order",
            "فترة الانتظار من 0 إلى 1440 دقيقة",
          );
        }
        const waitChanged = nextWait !== order.waitMinutes;
        const waitFee = waitingCharge(
          nextWait,
          pounds(settings.waitBlockFee),
        ).fee;
        const purchasesChanged = linesChanged(order.items, lines);
        const stopsChanged = nextStops !== order.stopCount;
        const baseChanged =
          order.kind === "EXTERNAL" &&
          nextExternal !== (order.externalBaseFee ? pounds(order.externalBaseFee) : null);
        const invoiceOpen =
          (order.status === "DELIVERED" || order.status === "COMPLETED") &&
          order.invoiceSentAt === null;
        if (!REVISABLE.includes(order.status)) {
          if (!invoiceOpen) {
            throw new OrderError(
              "invalid_transition",
              order.invoiceSentAt
                ? "لا يمكن تعديل فترة الانتظار بعد إرسال الفاتورة"
                : "لا يمكن تعديل المشتريات بعد التسليم أو الإلغاء",
            );
          }
          if (purchasesChanged || stopsChanged || baseChanged) {
            throw new OrderError(
              "invalid_transition",
              "بعد التسليم يمكن تعديل فترة الانتظار فقط",
            );
          }
        }
        if (!purchasesChanged && !stopsChanged && !baseChanged && !waitChanged) {
          return { changed: false as const };
        }
        const repurchase = order.status === "ON_THE_WAY";
        let itemAmounts = order.items.map((item) => pounds(item.lineAmount));
        if (purchasesChanged) {
          itemAmounts = carryLineAmounts(order.items, lines);
          await tx.orderItem.deleteMany({ where: { orderId } });
          if (lines.length > 0) {
            await tx.orderItem.createMany({
              data: lines.map((description, sortOrder) => ({
                orderId,
                description,
                quantity: 1,
                lineAmount: itemAmounts[sortOrder] ?? "0",
                sortOrder,
              })),
            });
          }
        }
        const itemsSubtotal = sumAmounts(itemAmounts);
        const reprice = stopsChanged || baseChanged;
        let deliveryFee: string | null = null;
        const nextSequence = (order.snapshots[0]?.sequence ?? 0) + 1;
        const now = new Date();
        if (reprice) {
          deliveryFee = feeOf(
            order.kind,
            nextStops,
            nextExternal,
            pounds(settings.orderBaseFee),
            pounds(settings.stopFee),
          );
          const amounts = calculateCommission(
            deliveryCommissionBase(deliveryFee, waitFee),
            rate,
          );
          const total = customerTotal(itemsSubtotal, deliveryFee, waitFee);
          const snapshot = await tx.orderFinancialSnapshot.create({
            data: {
              orderId,
              sequence: nextSequence,
              currencyCode: CURRENCY.code,
              itemsSubtotal,
              waitFee,
              deliveryFee,
              customerTotal: total,
              commissionRate: rate,
              commissionAmount: amounts.commission,
              captainDeliveryEarning: amounts.captainDeliveryEarning,
              commissionRuleId: BASE_COMMISSION_RULE.id,
              capturedById: actor.id,
              capturedAt: now,
            },
          });
          await tx.order.update({
            where: { id: orderId },
            data: {
              stopCount: nextStops,
              waitMinutes: nextWait,
              externalBaseFee: order.kind === "EXTERNAL" ? nextExternal : null,
              currentSnapshotId: snapshot.id,
              ...(repurchase
                ? {
                    status: "ASSIGNED" as const,
                    receiptContentType: null,
                    receiptCapturedAt: null,
                  }
                : {}),
            },
          });
          await tx.auditEvent.create({
            data: {
              actorId: actor.id,
              action: "order.priced",
              entityType: "order",
              entityId: orderId,
              metadata: { deliveryFee, commissionRate: rate, stopCount: nextStops },
            },
          });
        } else if (repurchase) {
          if (!order.currentSnapshot) {
            throw new OrderError("invalid_order", "لا توجد لقطة مالية للطلب");
          }
          deliveryFee = pounds(order.currentSnapshot.deliveryFee);
          const snapRate = order.currentSnapshot.commissionRate.toFixed(6);
          const amounts = calculateCommission(
            deliveryCommissionBase(deliveryFee, waitFee),
            snapRate,
          );
          const snapshot = await tx.orderFinancialSnapshot.create({
            data: {
              orderId,
              sequence: nextSequence,
              currencyCode: CURRENCY.code,
              itemsSubtotal,
              waitFee,
              deliveryFee,
              customerTotal: customerTotal(itemsSubtotal, deliveryFee, waitFee),
              commissionRate: snapRate,
              commissionAmount: amounts.commission,
              captainDeliveryEarning: amounts.captainDeliveryEarning,
              commissionRuleId: BASE_COMMISSION_RULE.id,
              capturedById: actor.id,
              capturedAt: now,
            },
          });
          await tx.order.update({
            where: { id: orderId },
            data: {
              status: "ASSIGNED",
              waitMinutes: nextWait,
              receiptContentType: null,
              receiptCapturedAt: null,
              currentSnapshotId: snapshot.id,
            },
          });
        } else if ((purchasesChanged || waitChanged) && order.currentSnapshot) {
          const keepFee = pounds(order.currentSnapshot.deliveryFee);
          const snapRate = order.currentSnapshot.commissionRate.toFixed(6);
          const amounts = calculateCommission(
            deliveryCommissionBase(keepFee, waitFee),
            snapRate,
          );
          const snapshot = await tx.orderFinancialSnapshot.create({
            data: {
              orderId,
              sequence: nextSequence,
              currencyCode: CURRENCY.code,
              itemsSubtotal,
              waitFee,
              deliveryFee: keepFee,
              customerTotal: customerTotal(itemsSubtotal, keepFee, waitFee),
              commissionRate: snapRate,
              commissionAmount: amounts.commission,
              captainDeliveryEarning: amounts.captainDeliveryEarning,
              commissionRuleId: BASE_COMMISSION_RULE.id,
              capturedById: actor.id,
              capturedAt: now,
            },
          });
          await tx.order.update({
            where: { id: orderId },
            data: {
              waitMinutes: nextWait,
              currentSnapshotId: snapshot.id,
              updatedAt: now,
            },
          });
        } else {
          await tx.order.update({
            where: { id: orderId },
            data: { updatedAt: new Date() },
          });
        }
        if (repurchase) {
          await tx.orderStatusChange.create({
            data: {
              orderId,
              fromStatus: "ON_THE_WAY",
              toStatus: "ASSIGNED",
              actorId: actor.id,
              note: "أُضيفت مشتريات",
            },
          });
        }
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "order.revised",
            entityType: "order",
            entityId: order.id,
            metadata: {
              code: order.code,
              repurchase,
              stopCount: nextStops,
              reprice,
              itemCount: lines.length,
            },
          },
        });
        return {
          changed: true as const,
          status: repurchase ? ("ASSIGNED" as const) : order.status,
          captainId: order.assignedCaptainId,
          repurchase,
          deliveryFee: reprice ? deliveryFee : null,
        };
      });
      if (result.changed && result.repurchase) {
        await unlink(receiptFile(orderId)).catch(() => undefined);
      }
      const detail = await requireDetail(orderId);
      if (!result.changed) {
        return detail;
      }
      if (result.status === "AVAILABLE") {
        publish({
          type: "order.available.upserted",
          preview: {
            orderId: detail.id,
            code: detail.code,
            areaLabel: detail.areaLabel,
            purchaseSummary: detail.items.length
              ? summarizePurchases(detail.items)
              : summarizePurchases(lines.map((description) => ({ description }))),
            itemCount: detail.itemCount,
            deliveryFee: detail.deliveryFee,
            currencyCode: "SYP",
            availableAt: detail.availableAt ?? new Date().toISOString(),
          },
        });
      }
      if (result.captainId) {
        if (result.repurchase) {
          publish({
            type: "order.status.changed",
            orderId: detail.id,
            captainId: result.captainId,
            fromStatus: "ON_THE_WAY",
            toStatus: "ASSIGNED",
            at: new Date().toISOString(),
          });
        }
        publish({
          type: "order.updated",
          orderId: detail.id,
          captainId: result.captainId,
          code: detail.code,
          customerName: detail.customerName,
          purchaseSummary: summarizePurchases(detail.items),
          repurchase: result.repurchase,
          items: detail.items.map((item) => ({
            id: item.id,
            description: item.description,
            lineAmount: item.lineAmount,
            quantity: item.quantity,
          })),
        });
        if (result.deliveryFee) {
          publish({
            type: "order.priced",
            orderId: detail.id,
            captainId: result.captainId,
            code: detail.code,
            deliveryFee: result.deliveryFee,
          });
        }
      }
      return detail;
    },

    async completePurchase(
      actor: AuthUser,
      orderId: string,
      input: CompletePurchaseInput,
    ): Promise<OrderDetail> {
      if (!Array.isArray(input.items) || input.items.length < 1) {
        throw new OrderError("invalid_order", "حدد ثمن كل بند");
      }
      const changed = await prisma.$transaction(async (tx) => {
        await lockOrder(tx, orderId);
        const order = await tx.order.findUnique({
          where: { id: orderId },
          include: {
            items: { orderBy: { sortOrder: "asc" } },
            currentSnapshot: true,
            snapshots: {
              select: { sequence: true },
              orderBy: { sequence: "desc" },
              take: 1,
            },
          },
        });
        if (!order) {
          throw new OrderError("not_found", "الطلب غير موجود");
        }
        const profile = await tx.captainProfile.findUnique({
          where: { userId: actor.id },
        });
        if (!profile || order.assignedCaptainId !== profile.id) {
          throw new OrderError("not_assignee", "هذا الطلب ليس مسندًا إليك");
        }
        if (
          order.status !== "ASSIGNED" &&
          order.status !== "PICKING_UP" &&
          order.status !== "PICKED_UP" &&
          order.status !== "ON_THE_WAY"
        ) {
          throw new OrderError(
            "invalid_transition",
            "لا يمكن تسجيل أثمان المشتريات في هذه الحالة",
          );
        }
        if (!order.currentSnapshot) {
          throw new OrderError("invalid_order", "لا توجد لقطة مالية للطلب");
        }
        const pricedExisting = input.items.filter(
          (
            item,
          ): item is {
            id: string;
            lineAmount: string;
            description?: string;
          } => typeof item.id === "string" && item.id.length > 0,
        );
        const newLines = input.items.filter(
          (item) =>
            !item.id &&
            typeof item.description === "string" &&
            item.description.trim().length > 0,
        );
        const byId = new Map(
          pricedExisting.map((item) => [item.id, item]),
        );
        if (byId.size !== pricedExisting.length) {
          throw new OrderError("invalid_order", "بنود المشتريات مكررة");
        }
        const knownIds = new Set(order.items.map((item) => item.id));
        for (const id of byId.keys()) {
          if (!knownIds.has(id)) {
            throw new OrderError("invalid_order", "بند مشتريات غير معروف");
          }
        }
        const keptItems = order.items.filter((item) => byId.has(item.id));
        const droppedItems = order.items.filter((item) => !byId.has(item.id));
        if (keptItems.length + newLines.length < 1) {
          throw new OrderError("invalid_order", "أضف بند مشتريات واحدًا على الأقل");
        }
        if (keptItems.length + newLines.length > MAX_PURCHASE_LINES) {
          throw new OrderError(
            "invalid_order",
            `عدد البنود حتى ${MAX_PURCHASE_LINES}`,
          );
        }
        if (droppedItems.length > 0) {
          await tx.orderItem.deleteMany({
            where: {
              orderId,
              id: { in: droppedItems.map((item) => item.id) },
            },
          });
        }
        const amounts: string[] = [];
        for (const item of keptItems) {
          const patch = byId.get(item.id)!;
          const lineAmount = patch.lineAmount;
          const nextDescription =
            typeof patch.description === "string"
              ? patch.description.trim()
              : item.description;
          if (!nextDescription) {
            throw new OrderError("invalid_order", "أدخل اسم كل بند");
          }
          if (nextDescription.length > MAX_PURCHASE_LINE_LENGTH) {
            throw new OrderError(
              "invalid_order",
              `كل بند حتى ${MAX_PURCHASE_LINE_LENGTH} حرفًا`,
            );
          }
          try {
            customerTotal(lineAmount, "0");
          } catch (error) {
            if (error instanceof MoneyInputError) {
              throw new OrderError("invalid_order", "ثمن البند يجب أن يكون مبلغًا صحيحًا");
            }
            throw error;
          }
          amounts.push(lineAmount);
          await tx.orderItem.update({
            where: { id: item.id },
            data: {
              lineAmount,
              description: nextDescription,
            },
          });
        }
        let sortOrder = keptItems.length;
        for (const line of newLines) {
          const description = line.description!.trim();
          if (description.length > MAX_PURCHASE_LINE_LENGTH) {
            throw new OrderError(
              "invalid_order",
              `كل بند حتى ${MAX_PURCHASE_LINE_LENGTH} حرفًا`,
            );
          }
          const lineAmount = line.lineAmount;
          try {
            customerTotal(lineAmount, "0");
          } catch (error) {
            if (error instanceof MoneyInputError) {
              throw new OrderError("invalid_order", "ثمن البند يجب أن يكون مبلغًا صحيحًا");
            }
            throw error;
          }
          amounts.push(lineAmount);
          await tx.orderItem.create({
            data: {
              orderId,
              description,
              quantity: 1,
              lineAmount,
              sortOrder,
            },
          });
          sortOrder += 1;
        }
        const itemsSubtotal = sumAmounts(amounts);
        const deliveryFee = pounds(order.currentSnapshot.deliveryFee);
        const keptWait = pounds(order.currentSnapshot.waitFee);
        const snapRate = order.currentSnapshot.commissionRate.toFixed(6);
        const commission = calculateCommission(
          deliveryCommissionBase(deliveryFee, keptWait),
          snapRate,
        );
        const total = customerTotal(itemsSubtotal, deliveryFee, keptWait);
        const now = new Date();

        const priorPurchase = await tx.orderPurchase.findFirst({
          where: {
            orderId,
            status: "RECORDED",
            reversesPurchaseId: null,
          },
        });
        if (priorPurchase) {
          if (!deps.reversePurchaseExpense) {
            throw new OrderError(
              "invalid_order",
              "يوجد مصروف شراء مسجّل ولا يمكن عكسه",
            );
          }
          await deps.reversePurchaseExpense({
            tx,
            actorId: actor.id,
            captainId: profile.id,
            orderId,
            purchaseId: priorPurchase.id,
            movementId: priorPurchase.custodyMovementId,
            amount: pounds(priorPurchase.amount),
          });
        }

        let custodyMovementId: string | null = null;
        if (deps.recordPurchaseExpense) {
          try {
            const recorded = await deps.recordPurchaseExpense({
              tx,
              actorId: actor.id,
              captainId: profile.id,
              orderId,
              amount: itemsSubtotal,
            });
            custodyMovementId = recorded.movementId;
          } catch (error) {
            if (
              error &&
              typeof error === "object" &&
              "code" in error &&
              error.code === "insufficient_balance"
            ) {
              throw new OrderError(
                "insufficient_balance",
                error instanceof Error
                  ? error.message
                  : "رصيد العهدة لا يكفي",
              );
            }
            throw error;
          }
        } else if (itemsSubtotal !== "0") {
          throw new OrderError(
            "completion_blocked",
            "تسجيل مصروف الشراء غير مهيأ على الخادم",
          );
        }

        await tx.orderPurchase.create({
          data: {
            orderId,
            custodyMovementId,
            amount: itemsSubtotal,
            currencyCode: CURRENCY.code,
            status: "RECORDED",
            recordedById: actor.id,
          },
        });

        const snapshot = await tx.orderFinancialSnapshot.create({
          data: {
            orderId,
            sequence: (order.snapshots[0]?.sequence ?? 0) + 1,
            currencyCode: CURRENCY.code,
            itemsSubtotal,
            waitFee: keptWait,
            deliveryFee,
            customerTotal: total,
            commissionRate: snapRate,
            commissionAmount: commission.commission,
            captainDeliveryEarning: commission.captainDeliveryEarning,
            commissionRuleId: BASE_COMMISSION_RULE.id,
            capturedById: actor.id,
            capturedAt: now,
          },
        });
        await tx.order.update({
          where: { id: orderId },
          data: {
            status: "ON_THE_WAY",
            currentSnapshotId: snapshot.id,
          },
        });
        await tx.orderStatusChange.create({
          data: {
            orderId,
            fromStatus: order.status,
            toStatus: "ON_THE_WAY",
            actorId: actor.id,
            note: "اكتمل الشراء",
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "order.purchase.completed",
            entityType: "order",
            entityId: orderId,
            metadata: {
              itemsSubtotal,
              deliveryFee,
              customerTotal: total,
              custodyMovementId,
            },
          },
        });
        return {
          fromStatus: order.status,
          captainId: profile.id,
          at: now.toISOString(),
        };
      });
      const detail = await requireDetail(orderId);
      publish({
        type: "order.status.changed",
        orderId,
        captainId: changed.captainId,
        fromStatus: changed.fromStatus,
        toStatus: "ON_THE_WAY",
        at: changed.at,
      });
      return detail;
    },

    async list(
      query: OrderListQuery,
    ): Promise<{
      orders: OrderListItem[];
      page: PageMeta;
      counts: OrderStatusCounts;
      needsInvoiceCount: number;
    }> {
      const q = query.q?.trim() ?? "";
      const digits = q.replace(/\D/g, "");
      const search: Prisma.OrderWhereInput = q
        ? {
            OR: [
              { code: { contains: q, mode: "insensitive" } },
              { customerName: { contains: q, mode: "insensitive" } },
              { areaLabel: { contains: q, mode: "insensitive" } },
              {
                items: {
                  some: { description: { contains: q, mode: "insensitive" } },
                },
              },
              {
                assignedCaptain: {
                  user: { displayName: { contains: q, mode: "insensitive" } },
                },
              },
              ...(digits.length >= 3
                ? [{ customerPhone: { contains: digits } }]
                : []),
            ],
          }
        : {};
      const ownership: Prisma.OrderWhereInput = query.createdById
        ? { createdById: query.createdById }
        : {};
      const invoiceFilter: Prisma.OrderWhereInput =
        query.invoiceSent === undefined
          ? {}
          : query.invoiceSent
            ? { invoiceSentAt: { not: null } }
            : { invoiceSentAt: null };
      const where: Prisma.OrderWhereInput = {
        ...search,
        ...ownership,
        ...invoiceFilter,
        ...(query.status && query.status.length > 0
          ? { status: { in: query.status } }
          : {}),
      };
      const countWhere: Prisma.OrderWhereInput = {
        ...search,
        ...ownership,
      };
      const [total, grouped, needsInvoiceCount] = await Promise.all([
        prisma.order.count({ where }),
        prisma.order.groupBy({
          by: ["status"],
          where: countWhere,
          _count: { _all: true },
        }),
        prisma.order.count({
          where: {
            ...countWhere,
            status: { in: ["DELIVERED", "COMPLETED"] },
            invoiceSentAt: null,
          },
        }),
      ]);
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await prisma.order.findMany({
        where,
        include: listInclude,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip: window.skip,
        take: query.pageSize,
      });
      const counts = Object.fromEntries(
        ORDER_STATUSES.map((status) => [status, 0]),
      ) as OrderStatusCounts;
      for (const row of grouped) {
        counts[row.status] = row._count._all;
      }
      return {
        orders: rows.map(listItemOf),
        page: window.meta,
        counts,
        needsInvoiceCount,
      };
    },

    async available(
      query: PageQuery & { q?: string },
    ): Promise<{ orders: OrderPreview[]; page: PageMeta }> {
      const q = query.q?.trim() ?? "";
      const where: Prisma.OrderWhereInput = {
        status: "AVAILABLE",
        ...(q
          ? {
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { areaLabel: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      };
      const total = await prisma.order.count({ where });
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await prisma.order.findMany({
        where,
        include: detailInclude,
        orderBy: [{ availableAt: "desc" }, { id: "desc" }],
        skip: window.skip,
        take: query.pageSize,
      });
      return { orders: rows.map(previewOf), page: window.meta };
    },

    async mine(
      actor: AuthUser,
      query: PageQuery & { status?: OrderStatus[] },
    ): Promise<{ orders: OrderDetail[]; page: PageMeta }> {
      const profile = await prisma.captainProfile.findUnique({
        where: { userId: actor.id },
      });
      if (!profile) {
        const window = pageWindow(0, query.page, query.pageSize);
        return { orders: [], page: window.meta };
      }
      const statuses =
        query.status && query.status.length > 0
          ? query.status
          : [...CAPTAIN_ORDER_STATUSES];
      const where: Prisma.OrderWhereInput = {
        assignedCaptainId: profile.id,
        status: { in: statuses },
      };
      const total = await prisma.order.count({ where });
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await prisma.order.findMany({
        where,
        include: detailInclude,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip: window.skip,
        take: query.pageSize,
      });
      return { orders: rows.map(detailOf), page: window.meta };
    },

    async read(actor: AuthUser, orderId: string): Promise<OrderDetail> {
      const order = await load(orderId);
      if (!order) {
        throw new OrderError("not_found", "الطلب غير موجود");
      }
      if (actor.permissions.includes("orders.read.all")) {
        return detailOf(order);
      }
      if (actor.permissions.includes("orders.read.own")) {
        const profile = await prisma.captainProfile.findUnique({
          where: { userId: actor.id },
        });
        if (profile && order.assignedCaptainId === profile.id) {
          return detailOf(order);
        }
      }
      throw new OrderError("not_found", "الطلب غير موجود");
    },

    async markInvoiceSent(
      actor: AuthUser,
      orderId: string,
    ): Promise<OrderDetail> {
      const existing = await load(orderId);
      if (!existing) {
        throw new OrderError("not_found", "الطلب غير موجود");
      }
      if (existing.invoiceSentAt) {
        return detailOf(existing);
      }
      await prisma.order.update({
        where: { id: orderId },
        data: { invoiceSentAt: new Date() },
      });
      await prisma.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "order.invoice_sent",
          entityType: "order",
          entityId: orderId,
          metadata: {},
        },
      });
      return requireDetail(orderId);
    },

    async claim(
      actor: AuthUser,
      orderId: string,
      idempotencyKey?: string,
    ): Promise<OrderDetail> {
      const profile = await prisma.captainProfile.findUnique({
        where: { userId: actor.id },
      });
      if (!profile) {
        throw new OrderError("claim_blocked", "لا يمكنك استلام طلب الآن");
      }
      return take(
        actor,
        orderId,
        profile.id,
        "CLAIM",
        idempotencyKey,
        true,
      );
    },

    async assign(
      actor: AuthUser,
      orderId: string,
      captainId: string,
      idempotencyKey?: string,
    ): Promise<OrderDetail> {
      const profile = await prisma.captainProfile.findUnique({
        where: { id: captainId },
      });
      if (!profile) {
        throw new OrderError("not_found", "الكابتن غير موجود");
      }
      return take(actor, orderId, profile.id, "MANUAL", idempotencyKey, true);
    },

    async release(
      actor: AuthUser,
      orderId: string,
      reason: string,
    ): Promise<OrderDetail> {
      const note = reason.trim();
      if (note.length < 1) {
        throw new OrderError("invalid_order", "اكتب سبب الإفلات");
      }
      const released = await prisma.$transaction(async (tx) => {
        await lockOrder(tx, orderId);
        const order = await tx.order.findUnique({ where: { id: orderId } });
        if (!order) {
          throw new OrderError("not_found", "الطلب غير موجود");
        }
        if (order.status !== "ASSIGNED") {
          throw new OrderError(
            "invalid_transition",
            "لا يمكن إفلات الطلب في هذه الحالة",
          );
        }
        const open = await tx.orderAssignment.findFirst({
          where: { orderId, releasedAt: null },
        });
        if (!open) {
          throw new OrderError(
            "invalid_transition",
            "لا يمكن إفلات الطلب في هذه الحالة",
          );
        }
        const now = new Date();
        await tx.orderAssignment.update({
          where: { id: open.id },
          data: {
            releasedAt: now,
            releasedById: actor.id,
            releaseReason: note,
          },
        });
        await tx.order.update({
          where: { id: orderId },
          data: {
            status: "AVAILABLE",
            assignedCaptainId: null,
            availableAt: now,
          },
        });
        await tx.orderStatusChange.create({
          data: {
            orderId,
            fromStatus: "ASSIGNED",
            toStatus: "AVAILABLE",
            actorId: actor.id,
            note,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "order.released",
            entityType: "order",
            entityId: orderId,
            metadata: { captainId: open.captainId },
          },
        });
        return open.captainId;
      });
      const detail = await requireDetail(orderId);
      publish({
        type: "order.released",
        orderId,
        captainId: released,
      });
      publish({
        type: "order.available.upserted",
        announce: true,
        preview: {
          orderId: detail.id,
          code: detail.code,
          areaLabel: detail.areaLabel,
          purchaseSummary: summarizePurchases(detail.items),
          itemCount: detail.itemCount,
          deliveryFee: detail.deliveryFee,
          currencyCode: "SYP",
          availableAt: detail.availableAt ?? new Date().toISOString(),
        },
      });
      return detail;
    },

    async cancel(
      actor: AuthUser,
      orderId: string,
      reason: string,
    ): Promise<OrderDetail> {
      const note = reason.trim();
      if (note.length < 1) {
        throw new OrderError("invalid_order", "اكتب سبب الإلغاء");
      }
      const previous = await prisma.$transaction(async (tx) => {
        await lockOrder(tx, orderId);
        const order = await tx.order.findUnique({ where: { id: orderId } });
        if (!order) {
          throw new OrderError("not_found", "الطلب غير موجود");
        }
        if (!CANCELLABLE.includes(order.status)) {
          throw new OrderError(
            "invalid_transition",
            "لا يمكن إلغاء الطلب في هذه الحالة",
          );
        }
        const collections = await tx.customerCollection.count({
          where: { orderId, status: { not: "REVERSED" } },
        });
        if (collections > 0) {
          throw new OrderError(
            "financial_lock",
            "الطلب مرتبط بتحصيل ويحتاج عكسًا قبل الإلغاء",
          );
        }
        const openPurchase = await tx.orderPurchase.findFirst({
          where: {
            orderId,
            status: "RECORDED",
            reversesPurchaseId: null,
          },
        });
        if (openPurchase) {
          if (!order.assignedCaptainId || !deps.reversePurchaseExpense) {
            throw new OrderError(
              "financial_lock",
              "الطلب مرتبط بمصروف شراء ويحتاج عكسًا قبل الإلغاء",
            );
          }
          await deps.reversePurchaseExpense({
            tx,
            actorId: actor.id,
            captainId: order.assignedCaptainId,
            orderId,
            purchaseId: openPurchase.id,
            movementId: openPurchase.custodyMovementId,
            amount: pounds(openPurchase.amount),
          });
        }
        const open = await tx.orderAssignment.findFirst({
          where: { orderId, releasedAt: null },
        });
        const now = new Date();
        if (open) {
          await tx.orderAssignment.update({
            where: { id: open.id },
            data: {
              releasedAt: now,
              releasedById: actor.id,
              releaseReason: note,
            },
          });
        }
        await tx.order.update({
          where: { id: orderId },
          data: {
            status: "CANCELLED",
            assignedCaptainId: null,
            cancelReason: note,
            cancelledById: actor.id,
          },
        });
        await tx.orderStatusChange.create({
          data: {
            orderId,
            fromStatus: order.status,
            toStatus: "CANCELLED",
            actorId: actor.id,
            note,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "order.cancelled",
            entityType: "order",
            entityId: orderId,
            metadata: { fromStatus: order.status },
          },
        });
        return order.status;
      });
      const detail = await requireDetail(orderId);
      if (previous === "AVAILABLE") {
        publish({ type: "order.available.removed", orderId });
      }
      publish({
        type: "order.status.changed",
        orderId,
        captainId: null,
        fromStatus: previous,
        toStatus: "CANCELLED",
        at: new Date().toISOString(),
      });
      return detail;
    },

    async advance(
      actor: AuthUser,
      orderId: string,
      requested: OrderStatus,
    ): Promise<OrderDetail> {
      const changed = await prisma.$transaction(async (tx) => {
        await lockOrder(tx, orderId);
        const order = await tx.order.findUnique({
          where: { id: orderId },
          include: { currentSnapshot: true },
        });
        if (!order) {
          throw new OrderError("not_found", "الطلب غير موجود");
        }
        const profile = await tx.captainProfile.findUnique({
          where: { userId: actor.id },
        });
        if (!profile || order.assignedCaptainId !== profile.id) {
          throw new OrderError("not_assignee", "هذا الطلب ليس مسندًا إليك");
        }
        if (requested === "COMPLETED") {
          if (order.status !== "DELIVERED" || !order.currentSnapshot) {
            throw new OrderError(
              "invalid_transition",
              "لا يمكن نقل الطلب إلى هذه الحالة",
            );
          }
          const collections = await tx.customerCollection.findMany({
            where: {
              orderId,
              status: "RECORDED",
              currencyCode: "SYP",
              reversesCollectionId: null,
            },
          });
          let collected = 0n;
          for (const row of collections) {
            collected += BigInt(row.amount.toFixed(0));
          }
          const due = BigInt(order.currentSnapshot.customerTotal.toFixed(0));
          if (collected !== due) {
            throw new OrderError(
              "completion_blocked",
              "لا يكتمل الطلب قبل تحصيل إجمالي العميل",
            );
          }
        } else if (NEXT_ORDER_STATUS[order.status] !== requested) {
          throw new OrderError(
            "invalid_transition",
            "لا يمكن نقل الطلب إلى هذه الحالة",
          );
        }
        if (requested === "DELIVERED" && !order.currentSnapshot) {
          throw new OrderError(
            "invalid_transition",
            "لا يمكن التسليم قبل وجود أجرة محسوبة",
          );
        }
        const now = new Date();
        await tx.order.update({
          where: { id: orderId },
          data: { status: requested },
        });
        await tx.orderStatusChange.create({
          data: {
            orderId,
            fromStatus: order.status,
            toStatus: requested,
            actorId: actor.id,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "order.status.updated",
            entityType: "order",
            entityId: orderId,
            metadata: { fromStatus: order.status, toStatus: requested },
          },
        });
        return {
          fromStatus: order.status,
          captainId: profile.id,
          at: now.toISOString(),
        };
      });
      const detail = await requireDetail(orderId);
      publish({
        type: "order.status.changed",
        orderId,
        captainId: changed.captainId,
        fromStatus: changed.fromStatus,
        toStatus: requested,
        at: changed.at,
      });
      return detail;
    },

    async saveReceipt(
      actor: AuthUser,
      orderId: string,
      imageBase64: string,
    ): Promise<OrderDetail> {
      const compact = imageBase64.replace(/\s/g, "");
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact) || compact.length > 8_000_000) {
        throw new OrderError("invalid_order", "صورة الفاتورة غير صالحة");
      }
      const bytes = Buffer.from(compact, "base64");
      if (bytes.length < 32 || bytes.length > 4_000_000) {
        throw new OrderError("invalid_order", "صورة الفاتورة غير صالحة");
      }
      const kind = imageKind(bytes);
      if (!kind) {
        throw new OrderError("invalid_order", "الصورة يجب أن تكون JPEG أو PNG أو WebP");
      }
      await prisma.$transaction(async (tx) => {
        await lockOrder(tx, orderId);
        const order = await tx.order.findUnique({ where: { id: orderId } });
        if (!order) {
          throw new OrderError("not_found", "الطلب غير موجود");
        }
        const profile = await tx.captainProfile.findUnique({
          where: { userId: actor.id },
        });
        if (!profile || order.assignedCaptainId !== profile.id) {
          throw new OrderError("not_assignee", "هذا الطلب ليس مسندًا إليك");
        }
        if (
          order.status !== "ASSIGNED" &&
          order.status !== "PICKING_UP" &&
          order.status !== "PICKED_UP" &&
          order.status !== "ON_THE_WAY"
        ) {
          throw new OrderError(
            "invalid_transition",
            "لا يمكن إرفاق صورة الفاتورة في هذه الحالة",
          );
        }
      });
      await mkdir(receiptsDir(), { recursive: true });
      const file = receiptFile(orderId);
      await writeFile(file, bytes);
      try {
        await prisma.$transaction(async (tx) => {
          await tx.order.update({
            where: { id: orderId },
            data: {
              receiptContentType: kind,
              receiptCapturedAt: new Date(),
            },
          });
          await tx.auditEvent.create({
            data: {
              actorId: actor.id,
              action: "order.receipt.saved",
              entityType: "order",
              entityId: orderId,
              metadata: { contentType: kind },
            },
          });
        });
      } catch (error) {
        await unlink(file).catch(() => undefined);
        throw error;
      }
      return requireDetail(orderId);
    },

    async readReceipt(
      actor: AuthUser,
      orderId: string,
    ): Promise<{ contentType: string; bytes: Buffer }> {
      await this.read(actor, orderId);
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        select: { receiptContentType: true, receiptCapturedAt: true },
      });
      if (!order?.receiptCapturedAt || !order.receiptContentType) {
        throw new OrderError("not_found", "لا توجد فاتورة لهذا الطلب");
      }
      const bytes = await readFile(receiptFile(orderId)).catch(() => null);
      if (!bytes) {
        throw new OrderError("not_found", "لا توجد فاتورة لهذا الطلب");
      }
      return { contentType: order.receiptContentType, bytes };
    },
  };

  async function take(
    actor: AuthUser,
    orderId: string,
    captainId: string,
    method: "CLAIM" | "MANUAL",
    idempotencyKey: string | undefined,
    announceLoss: boolean,
  ): Promise<OrderDetail> {
    if (idempotencyKey) {
      const existing = await prisma.orderAssignment.findUnique({
        where: { idempotencyKey },
      });
      if (existing) {
        if (existing.orderId === orderId && existing.captainId === captainId) {
          return requireDetail(orderId);
        }
        throw new OrderError(
          "idempotency_conflict",
          "مفتاح التكرار مستخدم لطلب آخر",
        );
      }
    }

    let assignedAt = new Date();
    try {
      assignedAt = await prisma.$transaction(
        async (tx) => {
          await lockOrder(tx, orderId);
          const order = await tx.order.findUnique({ where: { id: orderId } });
          if (!order) {
            throw new OrderError("not_found", "الطلب غير موجود");
          }
          if (order.status !== "AVAILABLE" || order.assignedCaptainId) {
            throw new OrderError("claim_lost", "الطلب لم يعد متاحًا");
          }
          await lockCaptain(tx, captainId);
          const captain = await tx.captainProfile.findUnique({
            where: { id: captainId },
            include: { user: true },
          });
          if (!captain) {
            throw new OrderError("not_found", "الكابتن غير موجود");
          }
          const active = await tx.order.count({
            where: {
              assignedCaptainId: captain.id,
              status: { in: [...ACTIVE_ORDER_STATUSES] },
            },
          });
          const block = claimBlock({
            status: captain.user.status,
            availability: captain.availability,
            activeOrderCount: active,
            maxActiveOrders: captain.maxActiveOrders,
          });
          if (block === "at_capacity") {
            throw new OrderError("at_capacity", "بلغت حد الطلبات النشطة");
          }
          if (block) {
            throw new OrderError("claim_blocked", "لا يمكنك استلام طلب الآن");
          }
          const now = new Date();
          const updated = await tx.order.updateMany({
            where: {
              id: orderId,
              status: "AVAILABLE",
              assignedCaptainId: null,
            },
            data: { status: "ASSIGNED", assignedCaptainId: captain.id },
          });
          if (updated.count !== 1) {
            throw new OrderError("claim_lost", "الطلب لم يعد متاحًا");
          }
          await tx.orderAssignment.create({
            data: {
              orderId,
              captainId: captain.id,
              method,
              idempotencyKey: idempotencyKey ?? null,
              assignedById: actor.id,
              assignedAt: now,
            },
          });
          await tx.orderStatusChange.create({
            data: {
              orderId,
              fromStatus: "AVAILABLE",
              toStatus: "ASSIGNED",
              actorId: actor.id,
            },
          });
          await tx.auditEvent.create({
            data: {
              actorId: actor.id,
              action: method === "CLAIM" ? "order.claimed" : "order.assigned",
              entityType: "order",
              entityId: orderId,
              metadata: { captainId: captain.id, method },
            },
          });
          return now;
        },
        { timeout: 15000 },
      );
    } catch (error) {
      if (isUnique(error, "idempotency") && idempotencyKey) {
        const existing = await prisma.orderAssignment.findUnique({
          where: { idempotencyKey },
        });
        if (
          existing &&
          existing.orderId === orderId &&
          existing.captainId === captainId
        ) {
          return requireDetail(orderId);
        }
        throw new OrderError(
          "idempotency_conflict",
          "مفتاح التكرار مستخدم لطلب آخر",
        );
      }
      if (
        announceLoss &&
        error instanceof OrderError &&
        error.code === "claim_lost"
      ) {
        publish({
          type: "order.assignment.lost",
          orderId,
          captainId,
        });
      }
      throw error;
    }

    const detail = await requireDetail(orderId);
    publish({ type: "order.available.removed", orderId });
    publish({
      type: "order.assigned",
      orderId,
      captainId,
      assignedAt: assignedAt.toISOString(),
    });
    return detail;
  }
}

export type OrdersService = ReturnType<typeof createOrdersService>;
