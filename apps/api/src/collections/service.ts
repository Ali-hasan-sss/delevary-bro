import {
  CURRENCY,
  JOURNAL_SOURCE,
  type AuthUser,
} from "@delivery/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";
import { postJournal, randomUUID } from "../accounting/journal.js";

export class CollectionError extends Error {
  readonly code:
    | "not_found"
    | "forbidden"
    | "invalid_amount"
    | "invalid_order"
    | "already_collected"
    | "amount_mismatch"
    | "idempotency_conflict"
    | "insufficient_balance";

  constructor(code: CollectionError["code"], message: string) {
    super(message);
    this.name = "CollectionError";
    this.code = code;
  }
}

export function collectionStatus(code: CollectionError["code"]): number {
  if (code === "not_found") {
    return 404;
  }
  if (code === "forbidden") {
    return 403;
  }
  if (
    code === "already_collected" ||
    code === "idempotency_conflict" ||
    code === "amount_mismatch" ||
    code === "insufficient_balance"
  ) {
    return 409;
  }
  return 400;
}

function pounds(value: { toFixed(digits: number): string } | string): string {
  return typeof value === "string" ? value : value.toFixed(0);
}

export type CollectionView = {
  id: string;
  orderId: string;
  amount: string;
  currencyCode: string;
  status: string;
  verifiedAt: string | null;
  createdAt: string;
};

export type CollectionsService = ReturnType<typeof createCollectionsService>;

type Tx = Prisma.TransactionClient;

export function createCollectionsService(deps: {
  prisma: PrismaClient;
  recordPurchaseExpense?: (input: {
    tx: Tx;
    actorId: string;
    captainId: string;
    orderId: string;
    amount: string;
  }) => Promise<{ movementId: string | null }>;
}) {
  const { prisma } = deps;

  function viewOf(row: {
    id: string;
    orderId: string;
    amount: { toFixed(n: number): string };
    currencyCode: string;
    status: string;
    verifiedAt: Date | null;
    createdAt: Date;
  }): CollectionView {
    return {
      id: row.id,
      orderId: row.orderId,
      amount: pounds(row.amount),
      currencyCode: row.currencyCode,
      status: row.status,
      verifiedAt: row.verifiedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /** Ensure a recorded purchase exists; heal from snapshot when missing. */
  async function ensurePurchase(
    tx: Tx,
    input: {
      actorId: string;
      captainId: string;
      orderId: string;
      itemsSubtotal: string;
    },
  ): Promise<string> {
    const open = await tx.orderPurchase.findFirst({
      where: {
        orderId: input.orderId,
        status: "RECORDED",
        reversesPurchaseId: null,
      },
    });
    if (open) {
      return pounds(open.amount);
    }
    let custodyMovementId: string | null = null;
    if (deps.recordPurchaseExpense) {
      try {
        const recorded = await deps.recordPurchaseExpense({
          tx,
          actorId: input.actorId,
          captainId: input.captainId,
          orderId: input.orderId,
          amount: input.itemsSubtotal,
        });
        custodyMovementId = recorded.movementId;
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "insufficient_balance"
        ) {
          throw new CollectionError(
            "insufficient_balance",
            error instanceof Error
              ? error.message
              : "رصيد العهدة لا يكفي لتسجيل مصروف الشراء",
          );
        }
        throw error;
      }
    } else if (input.itemsSubtotal !== "0") {
      throw new CollectionError(
        "invalid_order",
        "لا يُسجَّل التحصيل قبل مصروف الشراء",
      );
    }
    await tx.orderPurchase.create({
      data: {
        orderId: input.orderId,
        custodyMovementId,
        amount: input.itemsSubtotal,
        currencyCode: CURRENCY.code,
        status: "RECORDED",
        recordedById: input.actorId,
      },
    });
    return input.itemsSubtotal;
  }

  return {
    async submit(
      actor: AuthUser,
      orderId: string,
      amountRaw: string,
      idempotencyKey?: string,
    ): Promise<CollectionView> {
      if (!actor.permissions.includes("collections.submit")) {
        throw new CollectionError("forbidden", "ليست لديك صلاحية تسجيل التحصيل");
      }
      if (!/^(0|[1-9]\d*)$/.test(amountRaw)) {
        throw new CollectionError(
          "invalid_amount",
          "مبلغ التحصيل يجب أن يكون عددًا صحيحًا",
        );
      }

      if (idempotencyKey) {
        const prior = await prisma.customerCollection.findUnique({
          where: { idempotencyKey },
        });
        if (prior) {
          if (prior.orderId !== orderId || pounds(prior.amount) !== amountRaw) {
            throw new CollectionError(
              "idempotency_conflict",
              "مفتاح عدم التكرار مستخدم بتحصيل مختلف",
            );
          }
          return viewOf(prior);
        }
      }

      const collection = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUnique({
          where: { id: orderId },
          include: {
            currentSnapshot: true,
          },
        });
        if (!order) {
          throw new CollectionError("not_found", "الطلب غير موجود");
        }
        const profile = await tx.captainProfile.findUnique({
          where: { userId: actor.id },
        });
        if (!profile || order.assignedCaptainId !== profile.id) {
          throw new CollectionError("forbidden", "هذا الطلب ليس مسندًا إليك");
        }
        if (order.status !== "DELIVERED" && order.status !== "ON_THE_WAY") {
          throw new CollectionError(
            "invalid_order",
            "لا يُسجَّل التحصيل قبل اكتمال الشراء",
          );
        }
        if (!order.currentSnapshot) {
          throw new CollectionError("invalid_order", "لا توجد لقطة مالية للطلب");
        }
        const due = pounds(order.currentSnapshot.customerTotal);
        if (amountRaw !== due) {
          throw new CollectionError(
            "amount_mismatch",
            `التحصيل يجب أن يساوي إجمالي العميل ${due}`,
          );
        }
        const existing = await tx.customerCollection.findFirst({
          where: {
            orderId,
            status: { not: "REVERSED" },
          },
        });
        if (existing) {
          throw new CollectionError(
            "already_collected",
            "يوجد تحصيل مسجّل لهذا الطلب",
          );
        }

        const itemsSubtotal = await ensurePurchase(tx, {
          actorId: actor.id,
          captainId: profile.id,
          orderId,
          itemsSubtotal: pounds(order.currentSnapshot.itemsSubtotal),
        });
        const commission = pounds(order.currentSnapshot.commissionAmount);
        const earning = pounds(order.currentSnapshot.captainDeliveryEarning);
        if (
          BigInt(itemsSubtotal) + BigInt(commission) + BigInt(earning) !==
          BigInt(due)
        ) {
          throw new CollectionError(
            "invalid_order",
            "اللقطة المالية غير متسقة مع مصروف الشراء",
          );
        }

        const collectionId = randomUUID();
        const lines = [
          {
            accountCode: "1400" as const,
            debit: due,
            captainId: profile.id,
            orderId,
            memo: "تحصيل لدى الكابتن",
          },
          ...(itemsSubtotal !== "0"
            ? [
                {
                  accountCode: "1300" as const,
                  credit: itemsSubtotal,
                  captainId: profile.id,
                  orderId,
                  memo: "استرداد المشتريات",
                },
              ]
            : []),
          ...(earning !== "0"
            ? [
                {
                  accountCode: "2100" as const,
                  credit: earning,
                  captainId: profile.id,
                  orderId,
                  memo: "أجر الكابتن",
                },
              ]
            : []),
          ...(commission !== "0"
            ? [
                {
                  accountCode: "4100" as const,
                  credit: commission,
                  captainId: profile.id,
                  orderId,
                  memo: "إيراد عمولة",
                },
              ]
            : []),
        ];
        const entryId = await postJournal(tx, {
          postingKind: "CUSTOMER_COLLECTION",
          sourceType: JOURNAL_SOURCE.customerCollection,
          sourceId: collectionId,
          description: `تحصيل طلب ${order.code}`,
          createdById: actor.id,
          lines,
        });
        const row = await tx.customerCollection.create({
          data: {
            id: collectionId,
            orderId,
            amount: amountRaw,
            currencyCode: CURRENCY.code,
            status: "RECORDED",
            recordedById: actor.id,
            journalEntryId: entryId,
            idempotencyKey: idempotencyKey ?? null,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "collection.submit",
            entityType: "customer_collection",
            entityId: collectionId,
            metadata: { orderId, amount: amountRaw },
          },
        });
        return row;
      });

      return viewOf(collection);
    },

    async verify(
      actor: AuthUser,
      collectionId: string,
    ): Promise<CollectionView> {
      if (!actor.permissions.includes("collections.verify")) {
        throw new CollectionError("forbidden", "ليست لديك صلاحية التحقق من التحصيل");
      }
      const row = await prisma.customerCollection.findUnique({
        where: { id: collectionId },
      });
      if (!row) {
        throw new CollectionError("not_found", "التحصيل غير موجود");
      }
      if (row.status === "REVERSED") {
        throw new CollectionError("invalid_order", "لا يُتحقق من تحصيل معكوس");
      }
      if (row.status === "VERIFIED") {
        return viewOf(row);
      }
      const updated = await prisma.customerCollection.update({
        where: { id: collectionId },
        data: {
          status: "VERIFIED",
          verifiedById: actor.id,
          verifiedAt: new Date(),
        },
      });
      await prisma.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "collection.verify",
          entityType: "customer_collection",
          entityId: collectionId,
          metadata: { orderId: row.orderId },
        },
      });
      return viewOf(updated);
    },
  };
}
