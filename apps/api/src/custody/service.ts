import {
  CURRENCY,
  JOURNAL_SOURCE,
  businessDate,
  type AuthUser,
} from "@delivery/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";
import { postJournal, randomUUID } from "../accounting/journal.js";

type Tx = Prisma.TransactionClient;
type Store = PrismaClient | Prisma.TransactionClient;

export class CustodyError extends Error {
  readonly code:
    | "not_found"
    | "forbidden"
    | "invalid_amount"
    | "insufficient_balance"
    | "day_closed"
    | "idempotency_conflict"
    | "captain_inactive";

  constructor(code: CustodyError["code"], message: string) {
    super(message);
    this.name = "CustodyError";
    this.code = code;
  }
}

export function custodyStatus(code: CustodyError["code"]): number {
  if (code === "not_found") {
    return 404;
  }
  if (code === "forbidden") {
    return 403;
  }
  if (code === "idempotency_conflict") {
    return 409;
  }
  return 400;
}

function pounds(value: { toFixed(digits: number): string } | string): string {
  return typeof value === "string" ? value : value.toFixed(0);
}

function assertWholePositive(amount: string): string {
  if (!/^[1-9]\d*$/.test(amount)) {
    throw new CustodyError("invalid_amount", "المبلغ يجب أن يكون عددًا صحيحًا موجبًا");
  }
  return amount;
}

function toDateOnly(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

function signedDelta(
  type: string,
  amount: bigint,
): bigint {
  if (type === "ISSUE" || type === "CARRY_FORWARD") {
    return amount;
  }
  // Purchases do not change standing debt: balance = cash issued − returned.
  if (type === "RETURN") {
    return -amount;
  }
  if (type === "REVERSAL") {
    return amount;
  }
  return 0n;
}

export type CustodyView = {
  id: string;
  captainId: string;
  businessDate: string;
  status: string;
  openingBalance: string;
  balance: string;
  currencyCode: string;
};

export type CustodyMovementView = {
  id: string;
  type: string;
  amount: string;
  currencyCode: string;
  orderId: string | null;
  note: string | null;
  createdAt: string;
  reversesMovementId: string | null;
  reversed: boolean;
  editable: boolean;
};

type BalanceMovement = {
  id: string;
  type: string;
  amount: { toFixed(n: number): string } | string;
  reversesMovementId?: string | null;
};

function balanceFrom(opening: string, movements: readonly BalanceMovement[]): string {
  const byId = new Map(movements.map((movement) => [movement.id, movement]));
  let balance = BigInt(opening);
  for (const movement of movements) {
    // CARRY_FORWARD is the audit link into opening_balance; do not double-count.
    // PURCHASE is operational only; standing debt ignores it.
    if (movement.type === "CARRY_FORWARD" || movement.type === "PURCHASE") {
      continue;
    }
    const amount = BigInt(pounds(movement.amount));
    if (movement.type === "REVERSAL") {
      const original = movement.reversesMovementId
        ? byId.get(movement.reversesMovementId)
        : undefined;
      if (original) {
        if (original.type === "PURCHASE") {
          continue;
        }
        balance -= signedDelta(original.type, amount);
      } else {
        balance += amount;
      }
      continue;
    }
    balance += signedDelta(movement.type, amount);
  }
  return balance.toString();
}

function toMovementView(
  movement: {
    id: string;
    type: string;
    amount: { toFixed(n: number): string };
    currencyCode: string;
    orderId: string | null;
    note: string | null;
    createdAt: Date;
    reversesMovementId: string | null;
  },
  reversedIds: ReadonlySet<string>,
): CustodyMovementView {
  const reversed = reversedIds.has(movement.id);
  const editable =
    (movement.type === "ISSUE" || movement.type === "RETURN") &&
    !reversed &&
    !movement.reversesMovementId;
  return {
    id: movement.id,
    type: movement.type,
    amount: pounds(movement.amount),
    currencyCode: movement.currencyCode,
    orderId: movement.orderId,
    note: movement.note,
    createdAt: movement.createdAt.toISOString(),
    reversesMovementId: movement.reversesMovementId,
    reversed,
    editable,
  };
}

export type CustodyService = ReturnType<typeof createCustodyService>;

export function createCustodyService(deps: { prisma: PrismaClient }) {
  const { prisma } = deps;

  async function requireCaptainProfile(captainId: string) {
    const profile = await prisma.captainProfile.findUnique({
      where: { id: captainId },
      include: { user: { select: { id: true, status: true, displayName: true } } },
    });
    if (!profile) {
      throw new CustodyError("not_found", "الكابتن غير موجود");
    }
    return profile;
  }

  async function loadDay(tx: Tx, captainId: string, day: string) {
    return tx.dailyCustody.findUnique({
      where: {
        captainId_businessDate: {
          captainId,
          businessDate: toDateOnly(day),
        },
      },
      include: {
        movements: { orderBy: { createdAt: "asc" } },
      },
    });
  }

  async function ensureOpenDay(
    tx: Tx,
    captainId: string,
    openedById: string,
    at: Date = new Date(),
  ) {
    const day = businessDate(at);
    const existing = await loadDay(tx, captainId, day);
    if (existing) {
      if (existing.status === "CLOSED") {
        throw new CustodyError("day_closed", "عهدة هذا اليوم مغلقة");
      }
      return existing;
    }

    const previous = await tx.dailyCustody.findFirst({
      where: {
        captainId,
        businessDate: { lt: toDateOnly(day) },
      },
      orderBy: { businessDate: "desc" },
      include: { movements: { orderBy: { createdAt: "asc" } } },
    });
    const carried = previous
      ? balanceFrom(pounds(previous.openingBalance), previous.movements)
      : "0";

    if (previous && previous.status === "OPEN") {
      await tx.dailyCustody.update({
        where: { id: previous.id },
        data: {
          status: "CLOSED",
          closedAt: at,
          closedById: openedById,
        },
      });
    }

    const created = await tx.dailyCustody.create({
      data: {
        captainId,
        businessDate: toDateOnly(day),
        currencyCode: CURRENCY.code,
        status: "OPEN",
        openingBalance: carried,
        previousCustodyId: previous?.id ?? null,
        openedById,
      },
      include: {
        movements: { orderBy: { createdAt: "asc" } },
      },
    });

    if (previous && BigInt(carried) > 0n) {
      await tx.custodyMovement.create({
        data: {
          custodyId: created.id,
          type: "CARRY_FORWARD",
          amount: carried,
          currencyCode: CURRENCY.code,
          counterCustodyId: previous.id,
          journalEntryId: null,
          note: "ترحيل رصيد العهدة مع الكابتن",
          createdById: openedById,
        },
      });
      return loadDay(tx, captainId, day).then((row) => {
        if (!row) {
          throw new CustodyError("not_found", "يوم العهدة غير موجود");
        }
        return row;
      });
    }

    return created;
  }

  async function loadStanding(tx: Store, captainId: string, day?: string) {
    if (day) {
      return loadDay(tx, captainId, day);
    }
    const today = businessDate(new Date());
    const todayRow = await loadDay(tx, captainId, today);
    if (todayRow) {
      return todayRow;
    }
    return tx.dailyCustody.findFirst({
      where: { captainId },
      orderBy: { businessDate: "desc" },
      include: { movements: { orderBy: { createdAt: "asc" } } },
    });
  }

  /** Standing debt: cash issued to the captain minus returns (purchases ignored). */
  async function standingDebt(store: Store, captainId: string): Promise<string> {
    const movements = await store.custodyMovement.findMany({
      where: { custody: { captainId } },
      select: {
        id: true,
        type: true,
        amount: true,
        reversesMovementId: true,
      },
      orderBy: { createdAt: "asc" },
    });
    return balanceFrom("0", movements);
  }

  function viewOf(
    day: {
      id: string;
      captainId: string;
      businessDate: Date;
      status: string;
      openingBalance: { toFixed(n: number): string };
      currencyCode: string;
    },
    balance: string,
  ): CustodyView {
    return {
      id: day.id,
      captainId: day.captainId,
      businessDate: day.businessDate.toISOString().slice(0, 10),
      status: day.status,
      openingBalance: pounds(day.openingBalance),
      balance,
      currencyCode: day.currencyCode,
    };
  }

  function movementViews(
    movements: Array<{
      id: string;
      type: string;
      amount: { toFixed(n: number): string };
      currencyCode: string;
      orderId: string | null;
      note: string | null;
      createdAt: Date;
      reversesMovementId: string | null;
    }>,
  ): CustodyMovementView[] {
    const reversedIds = new Set(
      movements
        .filter((movement) => movement.reversesMovementId)
        .map((movement) => movement.reversesMovementId as string),
    );
    return movements.map((movement) => toMovementView(movement, reversedIds));
  }

  return {
    async getForCaptain(
      actor: AuthUser,
      captainId: string,
      day?: string,
    ): Promise<{ custody: CustodyView | null; movements: CustodyMovementView[] }> {
      const canAll = actor.permissions.includes("custody.read.all");
      const canOwn = actor.permissions.includes("custody.read.own");
      const profile = await requireCaptainProfile(captainId);
      if (!canAll) {
        if (!canOwn || profile.userId !== actor.id) {
          throw new CustodyError("forbidden", "ليست لديك صلاحية لقراءة هذه العهدة");
        }
      }
      const row = await loadStanding(prisma, captainId, day);
      if (!row) {
        return { custody: null, movements: [] };
      }
      const balance = await standingDebt(prisma, captainId);
      return {
        custody: viewOf(row, balance),
        movements: movementViews(row.movements),
      };
    },

    async standingBalance(captainId: string): Promise<{
      balance: string;
      currencyCode: string;
      businessDate: string | null;
    }> {
      const row = await loadStanding(prisma, captainId);
      if (!row) {
        return {
          balance: "0",
          currencyCode: CURRENCY.code,
          businessDate: null,
        };
      }
      return {
        balance: await standingDebt(prisma, captainId),
        currencyCode: row.currencyCode,
        businessDate: row.businessDate.toISOString().slice(0, 10),
      };
    },

    async getOwn(
      actor: AuthUser,
      day?: string,
    ): Promise<{ custody: CustodyView | null; movements: CustodyMovementView[] }> {
      const profile = await prisma.captainProfile.findUnique({
        where: { userId: actor.id },
      });
      if (!profile) {
        throw new CustodyError("not_found", "ملف الكابتن غير موجود");
      }
      return this.getForCaptain(actor, profile.id, day);
    },

    async issue(
      actor: AuthUser,
      captainId: string,
      amountRaw: string,
      idempotencyKey?: string,
      note?: string | null,
    ): Promise<{ custody: CustodyView; movement: CustodyMovementView }> {
      if (!actor.permissions.includes("custody.issue")) {
        throw new CustodyError("forbidden", "ليست لديك صلاحية إصدار العهدة");
      }
      const amount = assertWholePositive(amountRaw);
      const profile = await requireCaptainProfile(captainId);
      if (profile.user.status !== "ACTIVE") {
        throw new CustodyError("captain_inactive", "لا تُصدر عهدة لكابتن غير نشط");
      }
      if (idempotencyKey) {
        const prior = await prisma.custodyMovement.findUnique({
          where: { idempotencyKey },
        });
        if (prior) {
          if (prior.type !== "ISSUE" || pounds(prior.amount) !== amount) {
            throw new CustodyError(
              "idempotency_conflict",
              "مفتاح عدم التكرار مستخدم بحركة مختلفة",
            );
          }
          const day = await loadDay(
            prisma,
            captainId,
            businessDate(prior.createdAt),
          );
          if (!day) {
            throw new CustodyError("not_found", "يوم العهدة غير موجود");
          }
          return {
            custody: viewOf(day, await standingDebt(prisma, captainId)),
            movement: toMovementView(prior, new Set()),
          };
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        const day = await ensureOpenDay(tx, captainId, actor.id);
        const movementId = randomUUID();
        const entryId = await postJournal(tx, {
          postingKind: "CUSTODY_ISSUE",
          sourceType: JOURNAL_SOURCE.custodyMovement,
          sourceId: movementId,
          description: `إصدار عهدة للكابتن ${profile.user.displayName}`,
          createdById: actor.id,
          lines: [
            {
              accountCode: "1200",
              debit: amount,
              captainId,
              memo: "عهدة نقد",
            },
            {
              accountCode: "1100",
              credit: amount,
              memo: "نقد الشركة",
            },
          ],
        });
        const movement = await tx.custodyMovement.create({
          data: {
            id: movementId,
            custodyId: day.id,
            type: "ISSUE",
            amount,
            currencyCode: CURRENCY.code,
            journalEntryId: entryId,
            idempotencyKey: idempotencyKey ?? null,
            note: note?.trim() ? note.trim() : null,
            createdById: actor.id,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "custody.issue",
            entityType: "daily_custody",
            entityId: day.id,
            metadata: { amount, captainId, movementId },
          },
        });
        const refreshed = await loadDay(
          tx,
          captainId,
          day.businessDate.toISOString().slice(0, 10),
        );
        if (!refreshed) {
          throw new CustodyError("not_found", "يوم العهدة غير موجود");
        }
        return { day: refreshed, movement };
      });

      return {
        custody: viewOf(
          result.day,
          await standingDebt(prisma, result.day.captainId),
        ),
        movement: toMovementView(result.movement, new Set()),
      };
    },

    async returnCash(
      actor: AuthUser,
      amountRaw: string,
      captainId?: string,
      idempotencyKey?: string,
      note?: string | null,
    ): Promise<{ custody: CustodyView; movement: CustodyMovementView }> {
      const canReturn = actor.permissions.includes("custody.return");
      const canIssue = actor.permissions.includes("custody.issue");
      if (!canReturn && !canIssue) {
        throw new CustodyError("forbidden", "ليست لديك صلاحية إرجاع العهدة");
      }
      const amount = assertWholePositive(amountRaw);
      let targetCaptainId = captainId;
      if (!targetCaptainId) {
        const own = await prisma.captainProfile.findUnique({
          where: { userId: actor.id },
        });
        if (!own) {
          throw new CustodyError("not_found", "ملف الكابتن غير موجود");
        }
        targetCaptainId = own.id;
      } else if (
        !actor.permissions.includes("custody.read.all") &&
        !canIssue
      ) {
        const own = await prisma.captainProfile.findUnique({
          where: { userId: actor.id },
        });
        if (!own || own.id !== targetCaptainId) {
          throw new CustodyError("forbidden", "لا يمكن إرجاع عهدة كابتن آخر");
        }
      }

      if (idempotencyKey) {
        const prior = await prisma.custodyMovement.findUnique({
          where: { idempotencyKey },
        });
        if (prior) {
          if (prior.type !== "RETURN" || pounds(prior.amount) !== amount) {
            throw new CustodyError(
              "idempotency_conflict",
              "مفتاح عدم التكرار مستخدم بحركة مختلفة",
            );
          }
          const day = await prisma.dailyCustody.findUnique({
            where: { id: prior.custodyId },
            include: { movements: { orderBy: { createdAt: "asc" } } },
          });
          if (!day) {
            throw new CustodyError("not_found", "يوم العهدة غير موجود");
          }
          return {
            custody: viewOf(
              day,
              await standingDebt(prisma, day.captainId),
            ),
            movement: toMovementView(prior, new Set()),
          };
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        const day = await ensureOpenDay(tx, targetCaptainId!, actor.id);
        const balance = BigInt(await standingDebt(tx, targetCaptainId!));
        if (balance < BigInt(amount)) {
          throw new CustodyError(
            "insufficient_balance",
            "رصيد العهدة لا يكفي للإرجاع",
          );
        }
        const movementId = randomUUID();
        const entryId = await postJournal(tx, {
          postingKind: "CUSTODY_RETURN",
          sourceType: JOURNAL_SOURCE.custodyMovement,
          sourceId: movementId,
          description: "إرجاع عهدة نقد إلى الشركة عند المغادرة أو التسوية",
          createdById: actor.id,
          lines: [
            {
              accountCode: "1100",
              debit: amount,
              memo: "نقد الشركة",
            },
            {
              accountCode: "1200",
              credit: amount,
              captainId: targetCaptainId,
              memo: "عهدة نقد",
            },
          ],
        });
        const movement = await tx.custodyMovement.create({
          data: {
            id: movementId,
            custodyId: day.id,
            type: "RETURN",
            amount,
            currencyCode: CURRENCY.code,
            journalEntryId: entryId,
            idempotencyKey: idempotencyKey ?? null,
            note: note?.trim() ? note.trim() : null,
            createdById: actor.id,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "custody.return",
            entityType: "daily_custody",
            entityId: day.id,
            metadata: { amount, captainId: targetCaptainId, movementId },
          },
        });
        const refreshed = await loadDay(
          tx,
          targetCaptainId!,
          day.businessDate.toISOString().slice(0, 10),
        );
        if (!refreshed) {
          throw new CustodyError("not_found", "يوم العهدة غير موجود");
        }
        return { day: refreshed, movement };
      });

      return {
        custody: viewOf(
          result.day,
          await standingDebt(prisma, result.day.captainId),
        ),
        movement: toMovementView(result.movement, new Set()),
      };
    },

    async reverseManual(
      actor: AuthUser,
      movementId: string,
    ): Promise<{ custody: CustodyView; movements: CustodyMovementView[] }> {
      const canManage =
        actor.permissions.includes("custody.issue") ||
        actor.permissions.includes("custody.return");
      if (!canManage) {
        throw new CustodyError("forbidden", "ليست لديك صلاحية تعديل العهدة");
      }
      const result = await prisma.$transaction(async (tx) => {
        const original = await tx.custodyMovement.findUnique({
          where: { id: movementId },
          include: {
            custody: true,
            reversedBy: { select: { id: true } },
          },
        });
        if (!original) {
          throw new CustodyError("not_found", "بند العهدة غير موجود");
        }
        if (original.type !== "ISSUE" && original.type !== "RETURN") {
          throw new CustodyError(
            "invalid_amount",
            "لا يمكن حذف حركات النظام من جدول العهدة",
          );
        }
        if (original.reversedBy) {
          throw new CustodyError("idempotency_conflict", "البند محذوف مسبقًا");
        }
        if (!original.journalEntryId) {
          throw new CustodyError("not_found", "قيد البند غير موجود");
        }
        const captainId = original.custody.captainId;
        const amount = pounds(original.amount);
        const day = await ensureOpenDay(tx, captainId, actor.id);
        if (original.type === "RETURN") {
          // Reversing a return puts cash back with the captain.
        } else {
          const balance = BigInt(await standingDebt(tx, captainId));
          if (balance < BigInt(amount)) {
            throw new CustodyError(
              "insufficient_balance",
              "لا يمكن حذف الإصدار والرصيد الحالي لا يكفي",
            );
          }
        }
        const reverseId = randomUUID();
        const entryId = await postJournal(tx, {
          postingKind: "REVERSAL",
          sourceType: JOURNAL_SOURCE.custodyMovement,
          sourceId: reverseId,
          description:
            original.type === "ISSUE"
              ? "عكس بند إصدار عهدة"
              : "عكس بند إرجاع عهدة",
          createdById: actor.id,
          reversesEntryId: original.journalEntryId,
          lines:
            original.type === "ISSUE"
              ? [
                  {
                    accountCode: "1100",
                    debit: amount,
                    memo: "عكس نقد الشركة",
                  },
                  {
                    accountCode: "1200",
                    credit: amount,
                    captainId,
                    memo: "عكس عهدة نقد",
                  },
                ]
              : [
                  {
                    accountCode: "1200",
                    debit: amount,
                    captainId,
                    memo: "عكس إرجاع عهدة",
                  },
                  {
                    accountCode: "1100",
                    credit: amount,
                    memo: "عكس نقد الشركة",
                  },
                ],
        });
        await tx.custodyMovement.create({
          data: {
            id: reverseId,
            custodyId: day.id,
            type: "REVERSAL",
            amount,
            currencyCode: CURRENCY.code,
            reversesMovementId: original.id,
            journalEntryId: entryId,
            note: "حذف بند عهدة",
            createdById: actor.id,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "custody.movement.reverse",
            entityType: "custody_movement",
            entityId: original.id,
            metadata: { reverseId, captainId, amount, type: original.type },
          },
        });
        const refreshed = await loadDay(
          tx,
          captainId,
          day.businessDate.toISOString().slice(0, 10),
        );
        if (!refreshed) {
          throw new CustodyError("not_found", "يوم العهدة غير موجود");
        }
        return refreshed;
      });
      return {
        custody: viewOf(
          result,
          await standingDebt(prisma, result.captainId),
        ),
        movements: movementViews(result.movements),
      };
    },

    async replaceManual(
      actor: AuthUser,
      movementId: string,
      amountRaw: string,
      note?: string | null,
    ): Promise<{ custody: CustodyView; movements: CustodyMovementView[] }> {
      const canManage =
        actor.permissions.includes("custody.issue") ||
        actor.permissions.includes("custody.return");
      if (!canManage) {
        throw new CustodyError("forbidden", "ليست لديك صلاحية تعديل العهدة");
      }
      const amount = assertWholePositive(amountRaw);
      const original = await prisma.custodyMovement.findUnique({
        where: { id: movementId },
        include: {
          custody: true,
          reversedBy: { select: { id: true } },
        },
      });
      if (!original) {
        throw new CustodyError("not_found", "بند العهدة غير موجود");
      }
      if (original.type !== "ISSUE" && original.type !== "RETURN") {
        throw new CustodyError(
          "invalid_amount",
          "لا يمكن تعديل حركات النظام من جدول العهدة",
        );
      }
      if (original.reversedBy) {
        throw new CustodyError("idempotency_conflict", "البند محذوف مسبقًا");
      }
      await this.reverseManual(actor, movementId);
      if (original.type === "ISSUE") {
        await this.issue(
          actor,
          original.custody.captainId,
          amount,
          undefined,
          note ?? original.note,
        );
      } else {
        await this.returnCash(
          actor,
          amount,
          original.custody.captainId,
          undefined,
          note ?? original.note,
        );
      }
      return this.getForCaptain(actor, original.custody.captainId).then(
        (body) => ({
          custody: body.custody!,
          movements: body.movements,
        }),
      );
    },

    /** Used inside order purchase transactions. */
    async recordPurchaseInTx(
      tx: Tx,
      input: {
        actorId: string;
        captainId: string;
        orderId: string;
        amount: string;
        idempotencyKey?: string;
      },
    ): Promise<{ movementId: string | null }> {
      if (input.amount === "0") {
        return { movementId: null };
      }
      assertWholePositive(input.amount);
      const day = await ensureOpenDay(tx, input.captainId, input.actorId);
      const movementId = randomUUID();
      // Purchases do not reduce standing custody debt (1200). They park the
      // goods in 1300 against collections held by the captain (1400).
      const entryId = await postJournal(tx, {
        postingKind: "ORDER_PURCHASE",
        sourceType: JOURNAL_SOURCE.custodyMovement,
        sourceId: movementId,
        description: `مصروف شراء للطلب ${input.orderId}`,
        createdById: input.actorId,
        lines: [
          {
            accountCode: "1300",
            debit: input.amount,
            captainId: input.captainId,
            orderId: input.orderId,
            memo: "مشتريات قائمة",
          },
          {
            accountCode: "1400",
            credit: input.amount,
            captainId: input.captainId,
            orderId: input.orderId,
            memo: "مشتريات بانتظار التحصيل",
          },
        ],
      });
      await tx.custodyMovement.create({
        data: {
          id: movementId,
          custodyId: day.id,
          type: "PURCHASE",
          amount: input.amount,
          currencyCode: CURRENCY.code,
          orderId: input.orderId,
          journalEntryId: entryId,
          idempotencyKey: input.idempotencyKey ?? null,
          createdById: input.actorId,
        },
      });
      return { movementId };
    },

    async reversePurchaseInTx(
      tx: Tx,
      input: {
        actorId: string;
        captainId: string;
        orderId: string;
        purchaseId: string;
        movementId: string | null;
        amount: string;
      },
    ): Promise<void> {
      if (input.movementId && input.amount !== "0") {
        const original = await tx.custodyMovement.findUniqueOrThrow({
          where: { id: input.movementId },
        });
        if (!original.journalEntryId) {
          throw new CustodyError("not_found", "قيد مصروف الشراء غير موجود");
        }
        const day = await ensureOpenDay(tx, input.captainId, input.actorId);
        const movementId = randomUUID();
        const entryId = await postJournal(tx, {
          postingKind: "REVERSAL",
          sourceType: JOURNAL_SOURCE.custodyMovement,
          sourceId: movementId,
          description: `عكس مصروف شراء للطلب ${input.orderId}`,
          createdById: input.actorId,
          reversesEntryId: original.journalEntryId,
          lines: [
            {
              accountCode: "1400",
              debit: input.amount,
              captainId: input.captainId,
              orderId: input.orderId,
              memo: "عكس مشتريات بانتظار التحصيل",
            },
            {
              accountCode: "1300",
              credit: input.amount,
              captainId: input.captainId,
              orderId: input.orderId,
              memo: "عكس مشتريات",
            },
          ],
        });
        await tx.custodyMovement.create({
          data: {
            id: movementId,
            custodyId: day.id,
            type: "REVERSAL",
            amount: input.amount,
            currencyCode: CURRENCY.code,
            orderId: input.orderId,
            reversesMovementId: original.id,
            journalEntryId: entryId,
            createdById: input.actorId,
          },
        });
      }
      await tx.orderPurchase.update({
        where: { id: input.purchaseId },
        data: { status: "REVERSED" },
      });
    },
  };
}
