import {
  ACTIVE_ORDER_STATUSES,
  CURRENCY,
  pageWindow,
  type CaptainOrderStats,
  type CaptainWorkReport,
  type PageMeta,
  type StaffOrderView,
} from "@delivery/shared";
import type { PrismaClient } from "../generated/prisma/index.js";

function pounds(value: { toFixed(digits: number): string } | string): string {
  return typeof value === "string" ? value : value.toFixed(0);
}

/** Asia/Damascus is UTC+3 without DST; month bounds at local midnight. */
function monthBounds(year: number, month: number): { start: Date; end: Date } {
  const start = new Date(Date.UTC(year, month - 1, 1, -3, 0, 0));
  const endMonth = month === 12 ? 1 : month + 1;
  const endYear = month === 12 ? year + 1 : year;
  const end = new Date(Date.UTC(endYear, endMonth - 1, 1, -3, 0, 0));
  return { start, end };
}

/**
 * Home / due board: money fields cover unsettled completed orders only so
 * fees and net earnings clear when commission is settled.
 */
export async function captainOrderStats(
  prisma: PrismaClient,
  captainId: string,
): Promise<CaptainOrderStats> {
  const [completed, active, cancelled, completedOrders] = await Promise.all([
    prisma.order.count({
      where: { assignedCaptainId: captainId, status: "COMPLETED" },
    }),
    prisma.order.count({
      where: {
        assignedCaptainId: captainId,
        status: { in: [...ACTIVE_ORDER_STATUSES] },
      },
    }),
    prisma.order.count({
      where: { assignedCaptainId: captainId, status: "CANCELLED" },
    }),
    prisma.order.findMany({
      where: {
        assignedCaptainId: captainId,
        status: "COMPLETED",
        commissionSettledAt: null,
      },
      select: {
        currentSnapshot: {
          select: {
            customerTotal: true,
            itemsSubtotal: true,
            deliveryFee: true,
            captainDeliveryEarning: true,
            commissionAmount: true,
          },
        },
      },
    }),
  ]);

  let totalCustomer = 0n;
  let totalItems = 0n;
  let totalFees = 0n;
  let totalEarnings = 0n;
  let unpaidCommission = 0n;

  for (const order of completedOrders) {
    const snap = order.currentSnapshot;
    if (!snap) {
      continue;
    }
    totalCustomer += BigInt(pounds(snap.customerTotal));
    totalItems += BigInt(pounds(snap.itemsSubtotal));
    totalFees += BigInt(pounds(snap.deliveryFee));
    totalEarnings += BigInt(pounds(snap.captainDeliveryEarning));
    unpaidCommission += BigInt(pounds(snap.commissionAmount));
  }

  return {
    completedCount: completed,
    activeCount: active,
    cancelledCount: cancelled,
    totalCustomerAmount: totalCustomer.toString(),
    totalItemsSubtotal: totalItems.toString(),
    totalDeliveryFees: totalFees.toString(),
    companyCommission: unpaidCommission.toString(),
    captainEarningsDue: totalEarnings.toString(),
    currencyCode: CURRENCY.code,
  };
}

export async function listCaptainOrders(
  prisma: PrismaClient,
  captainId: string,
  query: { page: number; pageSize: number },
): Promise<{ orders: StaffOrderView[]; page: PageMeta }> {
  const where = { assignedCaptainId: captainId };
  const total = await prisma.order.count({ where });
  const window = pageWindow(total, query.page, query.pageSize);
  const rows = await prisma.order.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: window.skip,
    take: query.pageSize,
    select: {
      id: true,
      code: true,
      status: true,
      createdAt: true,
      commissionSettledAt: true,
      currentSnapshot: {
        select: {
          deliveryFee: true,
          waitFee: true,
          commissionAmount: true,
          customerTotal: true,
        },
      },
    },
  });
  return {
    orders: rows.map((row) => ({
      id: row.id,
      code: row.code,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      deliveryFee: row.currentSnapshot
        ? row.currentSnapshot.deliveryFee.toFixed(0)
        : null,
      waitFee: row.currentSnapshot
        ? row.currentSnapshot.waitFee.toFixed(0)
        : null,
      commissionAmount: row.currentSnapshot
        ? row.currentSnapshot.commissionAmount.toFixed(0)
        : null,
      customerTotal: row.currentSnapshot
        ? row.currentSnapshot.customerTotal.toFixed(0)
        : null,
      commissionSettled: row.commissionSettledAt !== null,
    })),
    page: window.meta,
  };
}

export async function captainMonthlyReport(
  prisma: PrismaClient,
  captainId: string,
  year: number,
  month: number,
): Promise<CaptainWorkReport> {
  const { start, end } = monthBounds(year, month);
  const [completedOrders, cancelledCount] = await Promise.all([
    prisma.order.findMany({
      where: {
        assignedCaptainId: captainId,
        status: "COMPLETED",
        statusChanges: {
          some: {
            toStatus: "COMPLETED",
            createdAt: { gte: start, lt: end },
          },
        },
      },
      select: {
        currentSnapshot: {
          select: {
            customerTotal: true,
            itemsSubtotal: true,
            deliveryFee: true,
            captainDeliveryEarning: true,
            commissionAmount: true,
          },
        },
      },
    }),
    prisma.order.count({
      where: {
        assignedCaptainId: captainId,
        status: "CANCELLED",
        statusChanges: {
          some: {
            toStatus: "CANCELLED",
            createdAt: { gte: start, lt: end },
          },
        },
      },
    }),
  ]);

  let totalCustomer = 0n;
  let totalItems = 0n;
  let totalFees = 0n;
  let totalEarnings = 0n;
  let totalCommission = 0n;

  for (const order of completedOrders) {
    const snap = order.currentSnapshot;
    if (!snap) {
      continue;
    }
    totalCustomer += BigInt(pounds(snap.customerTotal));
    totalItems += BigInt(pounds(snap.itemsSubtotal));
    totalFees += BigInt(pounds(snap.deliveryFee));
    totalEarnings += BigInt(pounds(snap.captainDeliveryEarning));
    totalCommission += BigInt(pounds(snap.commissionAmount));
  }

  return {
    year,
    month,
    completedCount: completedOrders.length,
    cancelledCount,
    totalCustomerAmount: totalCustomer.toString(),
    totalItemsSubtotal: totalItems.toString(),
    totalDeliveryFees: totalFees.toString(),
    companyCommission: totalCommission.toString(),
    captainEarnings: totalEarnings.toString(),
    currencyCode: CURRENCY.code,
  };
}
