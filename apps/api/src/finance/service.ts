import {
  CURRENCY,
  JOURNAL_SOURCE,
  pageWindow,
  type AuthUser,
  type CaptainCommissionDueView,
  type CaptainFineView,
  type CommissionSettlementView,
  type PageMeta,
} from "@delivery/shared";
import type { PrismaClient } from "../generated/prisma/index.js";
import { postJournal, randomUUID } from "../accounting/journal.js";

export class FinanceError extends Error {
  readonly code:
    | "not_found"
    | "forbidden"
    | "nothing_due"
    | "invalid_input"
    | "idempotency_conflict";

  constructor(code: FinanceError["code"], message: string) {
    super(message);
    this.name = "FinanceError";
    this.code = code;
  }
}

export function financeStatus(code: FinanceError["code"]): number {
  if (code === "not_found") {
    return 404;
  }
  if (code === "forbidden") {
    return 403;
  }
  if (
    code === "nothing_due" ||
    code === "idempotency_conflict" ||
    code === "invalid_input"
  ) {
    return code === "invalid_input" ? 400 : 409;
  }
  return 400;
}

function pounds(value: { toFixed(digits: number): string } | string): string {
  return typeof value === "string" ? value : value.toFixed(0);
}

function settlementViewOf(row: {
  id: string;
  captainId: string;
  amount: { toFixed(digits: number): string } | string;
  orderCount: number;
  currencyCode: string;
  settledAt: Date;
  captain: { user: { displayName: string } };
  fines: Array<{ amount: { toFixed(digits: number): string } | string }>;
}): CommissionSettlementView {
  let finesAmount = 0n;
  for (const fine of row.fines) {
    finesAmount += BigInt(pounds(fine.amount));
  }
  const amount = BigInt(pounds(row.amount));
  const commissionAmount = amount - finesAmount;
  return {
    id: row.id,
    captainId: row.captainId,
    captainName: row.captain.user.displayName,
    amount: amount.toString(),
    commissionAmount: commissionAmount.toString(),
    finesAmount: finesAmount.toString(),
    orderCount: row.orderCount,
    fineCount: row.fines.length,
    currencyCode: row.currencyCode,
    settledAt: row.settledAt.toISOString(),
  };
}

function fineViewOf(row: {
  id: string;
  captainId: string;
  amount: { toFixed(digits: number): string } | string;
  currencyCode: string;
  reason: string;
  createdAt: Date;
  settledAt: Date | null;
  commissionSettlementId: string | null;
  captain: { user: { displayName: string } };
  createdBy: { displayName: string };
}): CaptainFineView {
  return {
    id: row.id,
    captainId: row.captainId,
    captainName: row.captain.user.displayName,
    amount: pounds(row.amount),
    currencyCode: row.currencyCode,
    reason: row.reason,
    createdByName: row.createdBy.displayName,
    createdAt: row.createdAt.toISOString(),
    settledAt: row.settledAt?.toISOString() ?? null,
    commissionSettlementId: row.commissionSettlementId,
  };
}

export type FinanceService = ReturnType<typeof createFinanceService>;

export function createFinanceService(deps: { prisma: PrismaClient }) {
  const { prisma } = deps;

  return {
    async listCommissionDue(query: {
      page: number;
      pageSize: number;
      q: string;
    }): Promise<{ captains: CaptainCommissionDueView[]; page: PageMeta }> {
      const unpaid = await prisma.order.findMany({
        where: {
          status: "COMPLETED",
          commissionSettledAt: null,
          assignedCaptainId: { not: null },
          currentSnapshot: {
            is: { commissionAmount: { gt: 0 } },
          },
        },
        select: {
          assignedCaptainId: true,
          currentSnapshot: {
            select: {
              commissionAmount: true,
              deliveryFee: true,
            },
          },
          assignedCaptain: {
            select: {
              id: true,
              userId: true,
              user: {
                select: { displayName: true, phone: true },
              },
            },
          },
        },
      });

      const openFines = await prisma.captainFine.findMany({
        where: { settledAt: null },
        select: {
          captainId: true,
          amount: true,
          captain: {
            select: {
              id: true,
              userId: true,
              user: { select: { displayName: true, phone: true } },
            },
          },
        },
      });

      const byCaptain = new Map<
        string,
        {
          captainId: string;
          userId: string;
          displayName: string;
          phone: string | null;
          orderCount: number;
          commissionDue: bigint;
          finesDue: bigint;
          deliveryFees: bigint;
        }
      >();

      function ensureCaptain(captain: {
        id: string;
        userId: string;
        user: { displayName: string; phone: string | null };
      }) {
        const q = query.q.trim();
        if (q.length > 0) {
          const hay = `${captain.user.displayName} ${captain.user.phone ?? ""}`;
          if (!hay.includes(q)) {
            return null;
          }
        }
        const current = byCaptain.get(captain.id) ?? {
          captainId: captain.id,
          userId: captain.userId,
          displayName: captain.user.displayName,
          phone: captain.user.phone,
          orderCount: 0,
          commissionDue: 0n,
          finesDue: 0n,
          deliveryFees: 0n,
        };
        byCaptain.set(captain.id, current);
        return current;
      }

      for (const row of unpaid) {
        const captain = row.assignedCaptain;
        const snapshot = row.currentSnapshot;
        if (!captain || !snapshot || !row.assignedCaptainId) {
          continue;
        }
        const current = ensureCaptain(captain);
        if (!current) {
          continue;
        }
        current.orderCount += 1;
        current.commissionDue += BigInt(pounds(snapshot.commissionAmount));
        current.deliveryFees += BigInt(pounds(snapshot.deliveryFee));
      }

      for (const fine of openFines) {
        const current = ensureCaptain(fine.captain);
        if (!current) {
          continue;
        }
        current.finesDue += BigInt(pounds(fine.amount));
      }

      const all = [...byCaptain.values()]
        .filter((row) => row.commissionDue + row.finesDue > 0n)
        .sort((left, right) => {
          const leftTotal = left.commissionDue + left.finesDue;
          const rightTotal = right.commissionDue + right.finesDue;
          if (leftTotal === rightTotal) {
            return left.displayName.localeCompare(right.displayName, "ar");
          }
          return leftTotal > rightTotal ? -1 : 1;
        });

      const window = pageWindow(all.length, query.page, query.pageSize);
      const captains: CaptainCommissionDueView[] = all
        .slice(window.skip, window.skip + query.pageSize)
        .map((row) => {
          const totalDue = row.commissionDue + row.finesDue;
          return {
            captainId: row.captainId,
            userId: row.userId,
            displayName: row.displayName,
            phone: row.phone,
            orderCount: row.orderCount,
            commissionDue: row.commissionDue.toString(),
            finesDue: row.finesDue.toString(),
            totalDue: totalDue.toString(),
            deliveryFees: row.deliveryFees.toString(),
            currencyCode: CURRENCY.code,
          };
        });

      return { captains, page: window.meta };
    },

    async createFine(
      actor: AuthUser,
      input: { captainId: string; amount: string; reason: string },
    ): Promise<CaptainFineView> {
      if (!actor.permissions.includes("settlements.create")) {
        throw new FinanceError("forbidden", "ليست لديك صلاحية تغريم الكابتن");
      }
      if (!/^\d+$/.test(input.amount) || BigInt(input.amount) <= 0n) {
        throw new FinanceError("invalid_input", "أدخل مبلغ غرامة صالحًا");
      }
      const reason = input.reason.trim();
      if (reason.length < 2) {
        throw new FinanceError("invalid_input", "اكتب سبب الغرامة");
      }

      const captain = await prisma.captainProfile.findUnique({
        where: { id: input.captainId },
        include: { user: { select: { displayName: true } } },
      });
      if (!captain) {
        throw new FinanceError("not_found", "الكابتن غير موجود");
      }

      const created = await prisma.$transaction(async (tx) => {
        const fine = await tx.captainFine.create({
          data: {
            captainId: input.captainId,
            amount: input.amount,
            currencyCode: CURRENCY.code,
            reason,
            createdById: actor.id,
          },
          include: {
            captain: { include: { user: { select: { displayName: true } } } },
            createdBy: { select: { displayName: true } },
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "finance.fine.create",
            entityType: "captain_fine",
            entityId: fine.id,
            metadata: {
              captainId: input.captainId,
              amount: input.amount,
              reason,
            },
          },
        });
        return fine;
      });

      return fineViewOf(created);
    },

    async listFines(
      actor: AuthUser,
      query: {
        page: number;
        pageSize: number;
        captainId?: string;
        openOnly?: boolean;
      },
    ): Promise<{ fines: CaptainFineView[]; page: PageMeta }> {
      const isOwnOnly =
        !actor.permissions.includes("settlements.read.all") &&
        actor.permissions.includes("settlements.read.own");
      if (
        !actor.permissions.includes("settlements.read.all") &&
        !actor.permissions.includes("settlements.read.own")
      ) {
        throw new FinanceError("forbidden", "ليست لديك صلاحية عرض الغرامات");
      }

      let captainId = query.captainId;
      if (isOwnOnly) {
        const own = await prisma.captainProfile.findUnique({
          where: { userId: actor.id },
          select: { id: true },
        });
        if (!own) {
          throw new FinanceError("forbidden", "ليست لديك صلاحية عرض الغرامات");
        }
        if (captainId && captainId !== own.id) {
          throw new FinanceError("forbidden", "ليست لديك صلاحية عرض الغرامات");
        }
        captainId = own.id;
      }

      const where = {
        ...(captainId ? { captainId } : {}),
        ...(query.openOnly ? { settledAt: null } : {}),
      };
      const total = await prisma.captainFine.count({ where });
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await prisma.captainFine.findMany({
        where,
        include: {
          captain: { include: { user: { select: { displayName: true } } } },
          createdBy: { select: { displayName: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: window.skip,
        take: query.pageSize,
      });
      return {
        fines: rows.map(fineViewOf),
        page: window.meta,
      };
    },

    async settleCaptainCommission(
      actor: AuthUser,
      captainId: string,
      idempotencyKey?: string,
    ): Promise<CommissionSettlementView> {
      if (!actor.permissions.includes("settlements.create")) {
        throw new FinanceError("forbidden", "ليست لديك صلاحية تسديد العمولة");
      }

      if (idempotencyKey) {
        const prior = await prisma.commissionSettlement.findUnique({
          where: { idempotencyKey },
          include: {
            captain: { include: { user: { select: { displayName: true } } } },
            fines: { select: { amount: true } },
          },
        });
        if (prior) {
          if (prior.captainId !== captainId) {
            throw new FinanceError(
              "idempotency_conflict",
              "مفتاح عدم التكرار مستخدم لتسديد آخر",
            );
          }
          return settlementViewOf(prior);
        }
      }

      const settlement = await prisma.$transaction(async (tx) => {
        const captain = await tx.captainProfile.findUnique({
          where: { id: captainId },
          include: { user: { select: { displayName: true } } },
        });
        if (!captain) {
          throw new FinanceError("not_found", "الكابتن غير موجود");
        }

        const orders = await tx.order.findMany({
          where: {
            assignedCaptainId: captainId,
            status: "COMPLETED",
            commissionSettledAt: null,
            currentSnapshot: {
              is: { commissionAmount: { gt: 0 } },
            },
          },
          select: {
            id: true,
            currentSnapshot: { select: { commissionAmount: true } },
          },
        });
        const fines = await tx.captainFine.findMany({
          where: { captainId, settledAt: null },
          select: { id: true, amount: true },
        });
        if (orders.length === 0 && fines.length === 0) {
          throw new FinanceError(
            "nothing_due",
            "لا توجد عمولة أو غرامات مترتبة على هذا الكابتن",
          );
        }

        let commissionAmount = 0n;
        for (const order of orders) {
          commissionAmount += BigInt(
            pounds(order.currentSnapshot!.commissionAmount),
          );
        }
        let finesAmount = 0n;
        for (const fine of fines) {
          finesAmount += BigInt(pounds(fine.amount));
        }
        const amount = commissionAmount + finesAmount;
        if (amount <= 0n) {
          throw new FinanceError(
            "nothing_due",
            "لا توجد عمولة أو غرامات مترتبة على هذا الكابتن",
          );
        }

        const settlementId = randomUUID();
        const amountRaw = amount.toString();
        const parts = [
          commissionAmount > 0n
            ? `عمولة ${commissionAmount.toString()}`
            : null,
          finesAmount > 0n ? `غرامات ${finesAmount.toString()}` : null,
        ].filter(Boolean);
        const entryId = await postJournal(tx, {
          postingKind: "COMMISSION_SETTLEMENT",
          sourceType: JOURNAL_SOURCE.commissionSettlement,
          sourceId: settlementId,
          description: `تسديد (${parts.join(" + ")}) من ${captain.user.displayName}`,
          createdById: actor.id,
          lines: [
            {
              accountCode: "1100",
              debit: amountRaw,
              captainId,
              memo: "تحصيل عمولة/غرامات الشركة",
            },
            {
              accountCode: "1400",
              credit: amountRaw,
              captainId,
              memo: "تسليم مستحقات من تحصيلات الكابتن",
            },
          ],
        });

        const now = new Date();
        const created = await tx.commissionSettlement.create({
          data: {
            id: settlementId,
            captainId,
            amount: amountRaw,
            currencyCode: CURRENCY.code,
            orderCount: orders.length,
            journalEntryId: entryId,
            idempotencyKey: idempotencyKey ?? null,
            settledById: actor.id,
            settledAt: now,
          },
        });

        if (orders.length > 0) {
          await tx.order.updateMany({
            where: { id: { in: orders.map((order) => order.id) } },
            data: {
              commissionSettledAt: now,
              commissionSettlementId: settlementId,
            },
          });
        }

        if (fines.length > 0) {
          await tx.captainFine.updateMany({
            where: { id: { in: fines.map((fine) => fine.id) } },
            data: {
              settledAt: now,
              commissionSettlementId: settlementId,
            },
          });
        }

        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "finance.commission.settle",
            entityType: "commission_settlement",
            entityId: settlementId,
            metadata: {
              captainId,
              amount: amountRaw,
              commissionAmount: commissionAmount.toString(),
              finesAmount: finesAmount.toString(),
              orderCount: orders.length,
              fineCount: fines.length,
              orderIds: orders.map((order) => order.id),
              fineIds: fines.map((fine) => fine.id),
            },
          },
        });

        return settlementViewOf({
          ...created,
          captain: { user: { displayName: captain.user.displayName } },
          fines: fines.map((fine) => ({ amount: fine.amount })),
        });
      });

      return settlement;
    },

    async dashboard() {
      const today = ymdInDamascus(new Date());
      const days = Array.from({ length: 7 }, (_, index) =>
        addDamascusDays(today, index - 6),
      );
      const from = damascusStart(days[0] ?? today);
      const to = damascusStart(addDamascusDays(today, 1));
      const monthFrom = damascusStart(`${today.slice(0, 7)}-01`);
      const [completed, fines, dueOrders, dueFines, activeCaptains, totalCaptains, activeOrders] =
        await Promise.all([
          deps.prisma.orderStatusChange.groupBy({
            by: ["orderId"],
            where: { toStatus: "COMPLETED", createdAt: { gte: from, lt: to } },
            _min: { createdAt: true },
          }),
          deps.prisma.captainFine.findMany({
            where: {
              createdAt: { gte: from < monthFrom ? from : monthFrom, lt: to },
            },
            select: { amount: true, createdAt: true, settledAt: true },
          }),
          deps.prisma.order.findMany({
            where: {
              status: "COMPLETED",
              commissionSettledAt: null,
              currentSnapshot: { is: { commissionAmount: { gt: 0 } } },
            },
            select: {
              currentSnapshot: { select: { commissionAmount: true } },
            },
          }),
          deps.prisma.captainFine.aggregate({
            where: { settledAt: null },
            _sum: { amount: true },
          }),
          deps.prisma.captainProfile.count({
            where: { availability: "AVAILABLE", user: { status: "ACTIVE" } },
          }),
          deps.prisma.captainProfile.count({
            where: { user: { status: "ACTIVE" } },
          }),
          deps.prisma.order.count({
            where: { status: { in: ["ASSIGNED", "ON_THE_WAY", "DELIVERED"] } },
          }),
        ]);
      const snapshots = completed.length
        ? await deps.prisma.order.findMany({
            where: { id: { in: completed.map((row) => row.orderId) } },
            select: {
              id: true,
              currentSnapshot: { select: { commissionAmount: true } },
            },
          })
        : [];
      const commissionByOrder = new Map(
        snapshots.map((order) => [
          order.id,
          order.currentSnapshot
            ? BigInt(pounds(order.currentSnapshot.commissionAmount))
            : 0n,
        ]),
      );
      const commissionByDay = new Map<string, bigint>();
      let commissionToday = 0n;
      let commissionMonth = 0n;
      let completedToday = 0;
      let completedMonth = 0;
      for (const row of completed) {
        const at = row._min.createdAt;
        if (!at) {
          continue;
        }
        const day = ymdInDamascus(at);
        const amount = commissionByOrder.get(row.orderId) ?? 0n;
        commissionByDay.set(day, (commissionByDay.get(day) ?? 0n) + amount);
        if (day === today) {
          commissionToday += amount;
          completedToday += 1;
        }
        if (day >= `${today.slice(0, 7)}-01`) {
          commissionMonth += amount;
          completedMonth += 1;
        }
      }
      const finesByDay = new Map<string, bigint>();
      let finesToday = 0n;
      let finesMonth = 0n;
      let finesTotal = 0n;
      for (const fine of fines) {
        const amount = BigInt(pounds(fine.amount));
        const day = ymdInDamascus(fine.createdAt);
        if (day >= `${today.slice(0, 7)}-01`) {
          finesMonth += amount;
        }
        finesByDay.set(day, (finesByDay.get(day) ?? 0n) + amount);
        if (day === today) {
          finesToday += amount;
        }
      }
      const allFines = await deps.prisma.captainFine.aggregate({
        _sum: { amount: true },
      });
      finesTotal = BigInt(pounds(allFines._sum.amount ?? 0));
      let dueCommission = 0n;
      for (const order of dueOrders) {
        if (order.currentSnapshot) {
          dueCommission += BigInt(pounds(order.currentSnapshot.commissionAmount));
        }
      }
      const dueFineAmount = BigInt(pounds(dueFines._sum.amount ?? 0));
      return {
        today,
        revenueToday: (commissionToday + finesToday).toString(),
        commissionToday: commissionToday.toString(),
        finesToday: finesToday.toString(),
        completedOrdersToday: completedToday,
        revenueMonth: (commissionMonth + finesMonth).toString(),
        commissionMonth: commissionMonth.toString(),
        finesMonth: finesMonth.toString(),
        completedOrdersMonth: completedMonth,
        dueCommission: (dueCommission + dueFineAmount).toString(),
        fineAmount: finesTotal.toString(),
        activeCaptains,
        totalCaptains,
        activeOrders,
        revenueWeek: days.map((day) => ({
          date: day,
          commissions: (commissionByDay.get(day) ?? 0n).toString(),
          fines: (finesByDay.get(day) ?? 0n).toString(),
          revenue: (
            (commissionByDay.get(day) ?? 0n) + (finesByDay.get(day) ?? 0n)
          ).toString(),
        })),
      };
    },
  };
}

const DAMASCUS = "Asia/Damascus";

function ymdInDamascus(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DAMASCUS,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function addDamascusDays(ymd: string, days: number): string {
  const [year, month, day] = ymd.split("-").map(Number);
  const next = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + days));
  return next.toISOString().slice(0, 10);
}

function damascusStart(ymd: string): Date {
  return new Date(`${ymd}T00:00:00+03:00`);
}
