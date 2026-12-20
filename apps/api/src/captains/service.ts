import {
  ACTIVE_ORDER_STATUSES,
  claimBlock,
  pageWindow,
  type AuthUser,
  type CaptainAvailability,
  type CaptainDetailView,
  type CaptainMapPin,
  type CaptainOrderStats,
  type CaptainProfileView,
  type CaptainWorkReport,
  type ClaimBlock,
  type EquipmentHeldView,
  type PageMeta,
  type StaffOrderView,
  type StandingCustodyView,
  type UserStatus,
} from "@delivery/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";
import {
  captainMonthlyReport,
  captainOrderStats,
  listCaptainOrders,
} from "../people/stats.js";

type Store = PrismaClient | Prisma.TransactionClient;

export class CaptainError extends Error {
  readonly code:
    | "not_found"
    | "self_target"
    | "account_blocked"
    | "invalid_state";

  constructor(code: CaptainError["code"], message: string) {
    super(message);
    this.name = "CaptainError";
    this.code = code;
  }
}

export function captainStatus(code: CaptainError["code"]): number {
  if (code === "not_found") {
    return 404;
  }
  if (code === "account_blocked" || code === "invalid_state") {
    return 409;
  }
  return 400;
}

const profileInclude = {
  user: { select: { id: true, displayName: true, phone: true, status: true } },
} satisfies Prisma.CaptainProfileInclude;

type ProfileRow = Prisma.CaptainProfileGetPayload<{
  include: typeof profileInclude;
}>;

function isUserStatus(value: string): value is UserStatus {
  return value === "ACTIVE" || value === "SUSPENDED" || value === "DEACTIVATED";
}

export type CaptainsService = {
  list(query: {
    page: number;
    pageSize: number;
    q: string;
    status?: UserStatus;
    availability?: CaptainAvailability;
  }): Promise<{ captains: CaptainProfileView[]; page: PageMeta }>;
  own(userId: string): Promise<CaptainProfileView>;
  ownStats(userId: string): Promise<CaptainOrderStats>;
  ownMonthlyReport(
    userId: string,
    year: number,
    month: number,
  ): Promise<CaptainWorkReport>;
  updateProfile(
    actor: AuthUser,
    captainId: string,
    input: { availability: CaptainAvailability; notes: string | null },
  ): Promise<CaptainProfileView>;
  updateLimit(
    actor: AuthUser,
    captainId: string,
    maxActiveOrders: number,
  ): Promise<CaptainProfileView>;
  setOwnAvailability(
    actor: AuthUser,
    availability: CaptainAvailability,
  ): Promise<CaptainProfileView>;
  suspend(actor: AuthUser, captainId: string): Promise<CaptainProfileView>;
  resume(actor: AuthUser, captainId: string): Promise<CaptainProfileView>;
  locations(): Promise<CaptainMapPin[]>;
  reportLocation(
    user: AuthUser,
    latitude: number,
    longitude: number,
  ): Promise<CaptainMapPin>;
  detail(captainId: string): Promise<CaptainDetailView>;
  orders(
    captainId: string,
    query: { page: number; pageSize: number },
  ): Promise<{ orders: StaffOrderView[]; page: PageMeta }>;
};

const LOCATION_FRESH_MS = 90_000;

function pinOf(
  row: {
    id: string;
    availability: CaptainAvailability;
    locationLatitude: { toNumber(): number } | null;
    locationLongitude: { toNumber(): number } | null;
    locationAt: Date | null;
    user: { displayName: string; phone?: string | null };
  },
  activeOrderCount: number,
): CaptainMapPin | null {
  if (
    row.locationLatitude === null ||
    row.locationLongitude === null ||
    row.locationAt === null
  ) {
    return null;
  }
  return {
    id: row.id,
    displayName: row.user.displayName,
    phone: row.user.phone ?? null,
    availability: row.availability,
    activeOrderCount,
    latitude: row.locationLatitude.toNumber(),
    longitude: row.locationLongitude.toNumber(),
    at: row.locationAt.toISOString(),
  };
}

export function createCaptainsService(options: {
  prisma: PrismaClient;
  onSessionsRevoked?: (sessionIds: readonly string[]) => void;
  onLocation?: (pin: CaptainMapPin) => void;
  standingCustody?: (captainId: string) => Promise<StandingCustodyView>;
  listEquipment?: (userId: string) => Promise<EquipmentHeldView[]>;
}): CaptainsService {
  async function counts(ids: readonly string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (ids.length === 0) {
      return map;
    }
    const grouped = await options.prisma.order.groupBy({
      by: ["assignedCaptainId"],
      where: {
        assignedCaptainId: { in: [...ids] },
        status: { in: [...ACTIVE_ORDER_STATUSES] },
      },
      _count: { _all: true },
    });
    for (const row of grouped) {
      if (row.assignedCaptainId) {
        map.set(row.assignedCaptainId, row._count._all);
      }
    }
    return map;
  }

  function toView(row: ProfileRow, activeOrderCount: number): CaptainProfileView {
    const status = isUserStatus(row.user.status) ? row.user.status : "DEACTIVATED";
    const availability = row.availability;
    const block: ClaimBlock | null = claimBlock({
      status,
      availability,
      activeOrderCount,
      maxActiveOrders: row.maxActiveOrders,
    });
    return {
      id: row.id,
      userId: row.userId,
      displayName: row.user.displayName,
      phone: row.user.phone,
      status,
      availability,
      maxActiveOrders: row.maxActiveOrders,
      activeOrderCount,
      claimBlock: block,
      notes: row.notes,
    };
  }

  async function present(row: ProfileRow): Promise<CaptainProfileView> {
    const active = await counts([row.id]);
    return toView(row, active.get(row.id) ?? 0);
  }

  async function load(store: Store, captainId: string): Promise<ProfileRow> {
    const row = await store.captainProfile.findUnique({
      where: { id: captainId },
      include: profileInclude,
    });
    if (!row) {
      throw new CaptainError("not_found", "ملف الكابتن غير موجود");
    }
    return row;
  }

  async function revoke(store: Store, userId: string): Promise<string[]> {
    const open = await store.session.findMany({
      where: { userId, revokedAt: null },
      select: { id: true },
    });
    if (open.length === 0) {
      return [];
    }
    await store.session.updateMany({
      where: { id: { in: open.map((session) => session.id) } },
      data: { revokedAt: new Date() },
    });
    return open.map((session) => session.id);
  }

  return {
    async list(query) {
      const term = query.q.trim();
      const digits = term.replace(/\D/g, "");
      const where: Prisma.CaptainProfileWhereInput = {
        ...(query.availability ? { availability: query.availability } : {}),
        ...(query.status || term
          ? {
              user: {
                ...(query.status ? { status: query.status } : {}),
                ...(term
                  ? {
                      OR: [
                        {
                          displayName: {
                            contains: term,
                            mode: "insensitive",
                          },
                        },
                        ...(digits.length >= 3
                          ? [{ phone: { contains: digits } }]
                          : []),
                      ],
                    }
                  : {}),
              },
            }
          : {}),
      };
      const total = await options.prisma.captainProfile.count({ where });
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await options.prisma.captainProfile.findMany({
        where,
        include: profileInclude,
        orderBy: [{ user: { displayName: "asc" } }, { id: "asc" }],
        skip: window.skip,
        take: query.pageSize,
      });
      const active = await counts(rows.map((row) => row.id));
      return {
        captains: rows.map((row) => toView(row, active.get(row.id) ?? 0)),
        page: window.meta,
      };
    },

    async own(userId) {
      const row = await options.prisma.captainProfile.findUnique({
        where: { userId },
        include: profileInclude,
      });
      if (!row) {
        throw new CaptainError("not_found", "لا يوجد ملف كابتن");
      }
      if (
        row.user.status === "ACTIVE" &&
        !row.selfUnavailable &&
        row.availability !== "AVAILABLE"
      ) {
        const opened = await options.prisma.captainProfile.update({
          where: { id: row.id },
          data: { availability: "AVAILABLE" },
          include: profileInclude,
        });
        return present(opened);
      }
      return present(row);
    },

    async ownStats(userId) {
      const row = await options.prisma.captainProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!row) {
        throw new CaptainError("not_found", "لا يوجد ملف كابتن");
      }
      return captainOrderStats(options.prisma, row.id);
    },

    async ownMonthlyReport(userId, year, month) {
      const row = await options.prisma.captainProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!row) {
        throw new CaptainError("not_found", "لا يوجد ملف كابتن");
      }
      if (
        !Number.isInteger(year) ||
        year < 2020 ||
        year > 2100 ||
        !Number.isInteger(month) ||
        month < 1 ||
        month > 12
      ) {
        throw new CaptainError("invalid_state", "شهر التقرير غير صالح");
      }
      return captainMonthlyReport(options.prisma, row.id, year, month);
    },

    async updateProfile(actor, captainId, input) {
      const updated = await options.prisma.$transaction(async (tx) => {
        const current = await load(tx, captainId);
        if (input.availability === "AVAILABLE" && current.user.status !== "ACTIVE") {
          throw new CaptainError(
            "account_blocked",
            "الحساب الموقوف أو المعطل لا يصبح متاحًا",
          );
        }
        const row = await tx.captainProfile.update({
          where: { id: captainId },
          data: {
            availability: input.availability,
            selfUnavailable: input.availability === "UNAVAILABLE",
            notes: input.notes,
          },
          include: profileInclude,
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "captains.profile.updated",
            entityType: "captain_profile",
            entityId: captainId,
            metadata: {
              availability: input.availability,
              notes: input.notes,
            },
          },
        });
        return row;
      });
      return present(updated);
    },

    async updateLimit(actor, captainId, maxActiveOrders) {
      const updated = await options.prisma.$transaction(async (tx) => {
        await load(tx, captainId);
        const row = await tx.captainProfile.update({
          where: { id: captainId },
          data: { maxActiveOrders },
          include: profileInclude,
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "captains.limit.updated",
            entityType: "captain_profile",
            entityId: captainId,
            metadata: { maxActiveOrders },
          },
        });
        return row;
      });
      return present(updated);
    },

    async setOwnAvailability(actor, availability) {
      const updated = await options.prisma.$transaction(async (tx) => {
        const current = await tx.captainProfile.findUnique({
          where: { userId: actor.id },
          include: profileInclude,
        });
        if (!current) {
          throw new CaptainError("not_found", "لا يوجد ملف كابتن");
        }
        if (current.user.status !== "ACTIVE") {
          throw new CaptainError(
            "account_blocked",
            "الحساب الموقوف أو المعطل لا يبدل التوفر",
          );
        }
        const row = await tx.captainProfile.update({
          where: { id: current.id },
          data: {
            availability,
            selfUnavailable: availability === "UNAVAILABLE",
          },
          include: profileInclude,
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "captains.availability.updated",
            entityType: "captain_profile",
            entityId: current.id,
            metadata: { availability },
          },
        });
        return row;
      });
      return present(updated);
    },

    async suspend(actor, captainId) {
      const revokedIds = await options.prisma.$transaction(async (tx) => {
        const current = await load(tx, captainId);
        if (current.userId === actor.id) {
          throw new CaptainError("self_target", "لا يمكن إيقاف حسابك من هنا");
        }
        if (current.user.status === "DEACTIVATED") {
          throw new CaptainError("invalid_state", "الحساب المعطل لا يُوقف");
        }
        if (current.user.status === "SUSPENDED") {
          return { row: current, revoked: [] as string[] };
        }
        await tx.user.update({
          where: { id: current.userId },
          data: { status: "SUSPENDED" },
        });
        const row = await tx.captainProfile.update({
          where: { id: captainId },
          data: { availability: "UNAVAILABLE" },
          include: profileInclude,
        });
        const revoked = await revoke(tx, current.userId);
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "captains.suspended",
            entityType: "captain_profile",
            entityId: captainId,
            metadata: { userId: current.userId },
          },
        });
        return { row, revoked };
      });
      if (revokedIds.revoked.length > 0) {
        options.onSessionsRevoked?.(revokedIds.revoked);
      }
      return present(revokedIds.row);
    },

    async resume(actor, captainId) {
      const updated = await options.prisma.$transaction(async (tx) => {
        const current = await load(tx, captainId);
        if (current.userId === actor.id) {
          throw new CaptainError("self_target", "لا يمكن إعادة حسابك من هنا");
        }
        if (current.user.status === "DEACTIVATED") {
          throw new CaptainError("invalid_state", "الحساب المعطل لا يُستأنف");
        }
        if (current.user.status === "ACTIVE") {
          return current;
        }
        await tx.user.update({
          where: { id: current.userId },
          data: { status: "ACTIVE" },
        });
        const row = await tx.captainProfile.findUniqueOrThrow({
          where: { id: captainId },
          include: profileInclude,
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "captains.resumed",
            entityType: "captain_profile",
            entityId: captainId,
            metadata: { userId: current.userId },
          },
        });
        return row;
      });
      return present(updated);
    },

    async locations(): Promise<CaptainMapPin[]> {
      const since = new Date(Date.now() - LOCATION_FRESH_MS);
      const rows = await options.prisma.captainProfile.findMany({
        where: {
          locationAt: { gte: since },
          locationLatitude: { not: null },
          locationLongitude: { not: null },
          user: { status: "ACTIVE" },
        },
        include: { user: { select: { displayName: true, phone: true } } },
        orderBy: { user: { displayName: "asc" } },
      });
      const active = await counts(rows.map((row) => row.id));
      return rows.flatMap((row) => {
        const pin = pinOf(row, active.get(row.id) ?? 0);
        return pin ? [pin] : [];
      });
    },

    async reportLocation(
      user: AuthUser,
      latitude: number,
      longitude: number,
    ): Promise<CaptainMapPin> {
      const row = await options.prisma.captainProfile.findUnique({
        where: { userId: user.id },
        include: { user: { select: { displayName: true, status: true } } },
      });
      if (!row) {
        throw new CaptainError("not_found", "لا يوجد ملف كابتن");
      }
      if (row.user.status !== "ACTIVE") {
        throw new CaptainError("account_blocked", "الحساب غير نشط");
      }
      const updated = await options.prisma.captainProfile.update({
        where: { id: row.id },
        data: {
          locationLatitude: latitude.toFixed(6),
          locationLongitude: longitude.toFixed(6),
          locationAt: new Date(),
        },
        include: { user: { select: { displayName: true } } },
      });
      const active = await counts([updated.id]);
      const pin = pinOf(updated, active.get(updated.id) ?? 0);
      if (!pin) {
        throw new CaptainError("invalid_state", "تعذر حفظ الموقع");
      }
      options.onLocation?.(pin);
      return pin;
    },

    async detail(captainId) {
      const row = await load(options.prisma, captainId);
      const profile = await present(row);
      const [custody, equipment, stats] = await Promise.all([
        options.standingCustody?.(captainId) ??
          Promise.resolve({
            balance: "0",
            currencyCode: "SYP",
            businessDate: null,
          }),
        options.listEquipment?.(row.userId) ?? Promise.resolve([]),
        captainOrderStats(options.prisma, captainId),
      ]);
      return { profile, custody, equipment, stats };
    },

    async orders(captainId, query) {
      await load(options.prisma, captainId);
      return listCaptainOrders(options.prisma, captainId, query);
    },
  };
}
