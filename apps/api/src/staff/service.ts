import {
  CURRENCY,
  ROLE_KEYS,
  ROLE_NAMES,
  SYSTEM_USER_ID,
  USER_STATUSES,
  pageWindow,
  type AuthUser,
  type EquipmentHeldView,
  type PageMeta,
  type RoleKey,
  type StaffAccount,
  type StaffDetailView,
  type StaffOrderView,
  type StaffRoleOption,
  type StandingCustodyView,
  type UserStatus,
} from "@delivery/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";
import { hashPassword } from "../auth/passwords.js";
import { captainOrderStats, listCaptainOrders } from "../people/stats.js";

const roleKeySet = new Set<string>(ROLE_KEYS);
const statusSet = new Set<string>(USER_STATUSES);

export class StaffError extends Error {
  readonly code:
    | "phone_taken"
    | "not_found"
    | "last_admin"
    | "self_target"
    | "system_user"
    | "blocked"
    | "open_custody"
    | "open_equipment";

  constructor(code: StaffError["code"], message: string) {
    super(message);
    this.name = "StaffError";
    this.code = code;
  }
}

export function staffStatus(code: StaffError["code"]): number {
  if (code === "not_found") {
    return 404;
  }
  if (
    code === "phone_taken" ||
    code === "blocked" ||
    code === "open_custody" ||
    code === "open_equipment"
  ) {
    return 409;
  }
  return 400;
}

type StaffStore = PrismaClient | Prisma.TransactionClient;

const accountInclude = {
  roleLinks: { include: { role: true } },
  _count: { select: { expoPushTokens: true } },
} satisfies Prisma.UserInclude;

type AccountRow = Prisma.UserGetPayload<{ include: typeof accountInclude }>;

function isRoleKey(value: string): value is RoleKey {
  return roleKeySet.has(value);
}

function isUserStatus(value: string): value is UserStatus {
  return statusSet.has(value);
}

function toAccount(user: AccountRow): StaffAccount {
  const roles: RoleKey[] = [];
  for (const link of user.roleLinks) {
    if (isRoleKey(link.role.key)) {
      roles.push(link.role.key);
    }
  }
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    phone: user.phone,
    status: isUserStatus(user.status) ? user.status : "DEACTIVATED",
    roles,
    pushReady: user._count.expoPushTokens > 0,
  };
}

function isForeignKey(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2003"
  );
}

function uniqueTargets(error: unknown): string[] {
  if (typeof error !== "object" || error === null || !("meta" in error)) {
    return [];
  }
  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  if (typeof target === "string") {
    return [target];
  }
  if (!Array.isArray(target)) {
    return [];
  }
  return target.filter((item): item is string => typeof item === "string");
}

function isPhoneConflict(error: unknown): boolean {
  const targets = uniqueTargets(error);
  return targets.length === 0 || targets.some((target) => target.includes("phone"));
}

function isUniqueConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

const DEFAULT_CAPTAIN_LIMIT = 3;

export type CreateStaffInput = {
  displayName: string;
  password: string;
  role: RoleKey;
  phone: string;
  maxActiveOrders?: number;
};

export type StaffServiceOptions = {
  prisma: PrismaClient;
  now?: () => Date;
  onSessionsRevoked?: (sessionIds: readonly string[]) => void;
  standingCustody?: (captainId: string) => Promise<StandingCustodyView>;
  listEquipment?: (userId: string) => Promise<EquipmentHeldView[]>;
};

export function createStaffService(options: StaffServiceOptions) {
  const now = options.now ?? (() => new Date());

  async function assertClearedForLeave(userId: string): Promise<void> {
    const openEquipment = await options.prisma.equipmentAssignment.count({
      where: { holderUserId: userId, returnedAt: null },
    });
    if (openEquipment > 0) {
      throw new StaffError(
        "open_equipment",
        "يجب إرجاع معدات الشركة قبل تعطيل الحساب",
      );
    }
    const captain = await options.prisma.captainProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!captain || !options.standingCustody) {
      return;
    }
    const custody = await options.standingCustody(captain.id);
    if (BigInt(custody.balance) > 0n) {
      throw new StaffError(
        "open_custody",
        "يجب إرجاع عهدة النقد للشركة قبل تعطيل الحساب",
      );
    }
  }

  async function revokeAll(
    store: StaffStore,
    userId: string,
  ): Promise<string[]> {
    const open = await store.session.findMany({
      where: { userId, revokedAt: null },
      select: { id: true },
    });
    if (open.length === 0) {
      return [];
    }
    await store.session.updateMany({
      where: { id: { in: open.map((session) => session.id) } },
      data: { revokedAt: now() },
    });
    return open.map((session) => session.id);
  }

  return {
    async list(query: {
      page: number;
      pageSize: number;
      q: string;
      role?: RoleKey;
      status?: UserStatus;
    }): Promise<{ staff: StaffAccount[]; page: PageMeta }> {
      const term = query.q.trim();
      const digits = term.replace(/\D/g, "");
      const where: Prisma.UserWhereInput = {
        id: { not: SYSTEM_USER_ID },
        ...(query.status ? { status: query.status } : {}),
        ...(query.role
          ? { roleLinks: { some: { role: { key: query.role } } } }
          : {}),
        ...(term
          ? {
              OR: [
                { displayName: { contains: term, mode: "insensitive" } },
                ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
              ],
            }
          : {}),
      };
      const total = await options.prisma.user.count({ where });
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await options.prisma.user.findMany({
        where,
        include: accountInclude,
        orderBy: [{ displayName: "asc" }, { id: "asc" }],
        skip: window.skip,
        take: query.pageSize,
      });
      return { staff: rows.map(toAccount), page: window.meta };
    },

    roles(): StaffRoleOption[] {
      return ROLE_KEYS.map((key) => ({ key, name: ROLE_NAMES[key] }));
    },

    async create(
      actor: AuthUser,
      input: CreateStaffInput,
    ): Promise<StaffAccount> {
      const role = await options.prisma.role.findUnique({
        where: { key: input.role },
      });
      if (!role) {
        throw new StaffError("not_found", "الدور غير موجود");
      }
      const passwordHash = await hashPassword(input.password);
      try {
        const created = await options.prisma.$transaction(async (tx) => {
          let username = `u${input.phone}`.slice(0, 64);
          for (let attempt = 0; attempt < 4; attempt += 1) {
            const taken = await tx.user.findUnique({
              where: { username },
              select: { id: true },
            });
            if (!taken) {
              break;
            }
            username = `u${input.phone}${attempt + 1}`.slice(0, 64);
            if (attempt === 3) {
              throw new StaffError("phone_taken", "رقم الهاتف مستخدم");
            }
          }
          const user = await tx.user.create({
            data: {
              username,
              displayName: input.displayName,
              phone: input.phone,
              passwordHash,
              status: "ACTIVE",
              createdById: actor.id,
              roleLinks: { create: { roleId: role.id } },
            },
            include: accountInclude,
          });
          if (input.role === "CAPTAIN") {
            await tx.captainProfile.create({
              data: {
                userId: user.id,
                maxActiveOrders: input.maxActiveOrders ?? DEFAULT_CAPTAIN_LIMIT,
              },
            });
          }
          await tx.auditEvent.create({
            data: {
              actorId: actor.id,
              action: "staff.created",
              entityType: "user",
              entityId: user.id,
              metadata: {
                username: user.username,
                role: input.role,
                ...(input.role === "CAPTAIN"
                  ? {
                      maxActiveOrders:
                        input.maxActiveOrders ?? DEFAULT_CAPTAIN_LIMIT,
                    }
                  : {}),
              },
            },
          });
          return user;
        });
        return toAccount(created);
      } catch (error) {
        if (error instanceof StaffError) {
          throw error;
        }
        if (isUniqueConflict(error) && isPhoneConflict(error)) {
          throw new StaffError("phone_taken", "رقم الهاتف مستخدم");
        }
        throw error;
      }
    },

    async detail(userId: string): Promise<StaffDetailView> {
      if (userId === SYSTEM_USER_ID) {
        throw new StaffError("system_user", "هذا الحساب غير متاح");
      }
      const user = await options.prisma.user.findUnique({
        where: { id: userId },
        include: {
          ...accountInclude,
          captainProfile: { select: { id: true } },
        },
      });
      if (!user) {
        throw new StaffError("not_found", "الحساب غير موجود");
      }
      const captainId = user.captainProfile?.id ?? null;
      const [equipment, custody, stats] = await Promise.all([
        options.listEquipment?.(userId) ?? Promise.resolve([]),
        captainId && options.standingCustody
          ? options.standingCustody(captainId)
          : Promise.resolve(null),
        captainId
          ? captainOrderStats(options.prisma, captainId)
          : Promise.resolve(null),
      ]);
      return {
        account: toAccount(user),
        equipment,
        captainId,
        custody: custody
          ? custody
          : captainId
            ? {
                balance: "0",
                currencyCode: CURRENCY.code,
                businessDate: null,
              }
            : null,
        stats,
      };
    },

    async orders(
      userId: string,
      query: { page: number; pageSize: number },
    ): Promise<{ orders: StaffOrderView[]; page: PageMeta }> {
      if (userId === SYSTEM_USER_ID) {
        throw new StaffError("system_user", "هذا الحساب غير متاح");
      }
      const user = await options.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, captainProfile: { select: { id: true } } },
      });
      if (!user) {
        throw new StaffError("not_found", "الحساب غير موجود");
      }
      const captainId = user.captainProfile?.id ?? null;
      if (!captainId) {
        const window = pageWindow(0, query.page, query.pageSize);
        return { orders: [], page: window.meta };
      }
      return listCaptainOrders(options.prisma, captainId, query);
    },

    async deactivate(actor: AuthUser, userId: string): Promise<void> {
      if (userId === actor.id) {
        throw new StaffError("self_target", "لا يمكن تعطيل حسابك من هنا");
      }
      if (userId === SYSTEM_USER_ID) {
        throw new StaffError("system_user", "هذا الحساب غير متاح");
      }
      await assertClearedForLeave(userId);
      const revokedIds = await options.prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          include: accountInclude,
        });
        if (!user || user.id === SYSTEM_USER_ID) {
          throw new StaffError("not_found", "الحساب غير موجود");
        }
        const isAdmin = user.roleLinks.some((link) => link.role.key === "ADMIN");
        if (isAdmin) {
          const others = await tx.user.count({
            where: {
              id: { not: userId },
              status: "ACTIVE",
              roleLinks: { some: { role: { key: "ADMIN" } } },
            },
          });
          if (others === 0) {
            throw new StaffError(
              "last_admin",
              "لا يمكن تعطيل آخر مدير نشط",
            );
          }
        }
        await tx.user.update({
          where: { id: userId },
          data: { status: "DEACTIVATED" },
        });
        const revoked = await revokeAll(tx, userId);
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "staff.deactivated",
            entityType: "user",
            entityId: userId,
            metadata: { username: user.username },
          },
        });
        return revoked;
      });
      if (revokedIds.length > 0) {
        options.onSessionsRevoked?.(revokedIds);
      }
    },

    async update(
      actor: AuthUser,
      userId: string,
      input: {
        displayName: string;
        phone: string;
        role: RoleKey;
        maxActiveOrders?: number;
      },
    ): Promise<StaffAccount> {
      if (userId === SYSTEM_USER_ID) {
        throw new StaffError("system_user", "هذا الحساب غير متاح");
      }
      const role = await options.prisma.role.findUnique({
        where: { key: input.role },
      });
      if (!role) {
        throw new StaffError("not_found", "الدور غير موجود");
      }
      try {
        const updated = await options.prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          include: accountInclude,
        });
        if (!user || user.id === SYSTEM_USER_ID) {
          throw new StaffError("not_found", "الحساب غير موجود");
        }
        const wasAdmin = user.roleLinks.some(
          (link) => link.role.key === "ADMIN",
        );
        if (wasAdmin && input.role !== "ADMIN") {
          const others = await tx.user.count({
            where: {
              id: { not: userId },
              status: "ACTIVE",
              roleLinks: { some: { role: { key: "ADMIN" } } },
            },
          });
          if (others === 0) {
            throw new StaffError("last_admin", "لا يمكن تغيير دور آخر مدير نشط");
          }
        }
        await tx.userRole.deleteMany({ where: { userId } });
        await tx.userRole.create({ data: { userId, roleId: role.id } });
        if (input.role === "CAPTAIN") {
          const profile = await tx.captainProfile.findUnique({
            where: { userId },
          });
          if (!profile) {
            await tx.captainProfile.create({
              data: {
                userId,
                maxActiveOrders: input.maxActiveOrders ?? DEFAULT_CAPTAIN_LIMIT,
              },
            });
          }
        }
        const next = await tx.user.update({
          where: { id: userId },
          data: { displayName: input.displayName, phone: input.phone },
          include: accountInclude,
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "staff.updated",
            entityType: "user",
            entityId: userId,
            metadata: { username: user.username, role: input.role },
          },
        });
        return next;
      });
      return toAccount(updated);
      } catch (error) {
        if (error instanceof StaffError) {
          throw error;
        }
        if (isUniqueConflict(error) && isPhoneConflict(error)) {
          throw new StaffError("phone_taken", "رقم الهاتف مستخدم");
        }
        throw error;
      }
    },

    async remove(actor: AuthUser, userId: string): Promise<void> {
      if (userId === actor.id) {
        throw new StaffError("self_target", "لا يمكن حذف حسابك");
      }
      if (userId === SYSTEM_USER_ID) {
        throw new StaffError("system_user", "هذا الحساب غير متاح");
      }
      try {
        const revokedIds = await options.prisma.$transaction(async (tx) => {
          const user = await tx.user.findUnique({
            where: { id: userId },
            include: accountInclude,
          });
          if (!user || user.id === SYSTEM_USER_ID) {
            throw new StaffError("not_found", "الحساب غير موجود");
          }
          const isAdmin = user.roleLinks.some(
            (link) => link.role.key === "ADMIN",
          );
          if (isAdmin) {
            const others = await tx.user.count({
              where: {
                id: { not: userId },
                status: "ACTIVE",
                roleLinks: { some: { role: { key: "ADMIN" } } },
              },
            });
            if (others === 0) {
              throw new StaffError("last_admin", "لا يمكن حذف آخر مدير نشط");
            }
          }
          const acted = await tx.auditEvent.count({
            where: { actorId: userId },
          });
          if (acted > 0) {
            throw new StaffError(
              "blocked",
              "لا يمكن حذف هذا الحساب لوجود سجل مرتبط. عطّله بدلاً من ذلك.",
            );
          }
          const open = await tx.session.findMany({
            where: { userId, revokedAt: null },
            select: { id: true },
          });
          await tx.user.updateMany({
            where: { createdById: userId },
            data: { createdById: null },
          });
          await tx.session.updateMany({
            where: { userId },
            data: { replacedBySessionId: null },
          });
          await tx.session.deleteMany({ where: { userId } });
          await tx.device.deleteMany({ where: { userId } });
          await tx.passwordResetToken.deleteMany({
            where: { OR: [{ userId }, { createdById: userId }] },
          });
          await tx.userRole.deleteMany({ where: { userId } });
          await tx.captainProfile.deleteMany({ where: { userId } });
          await tx.auditEvent.create({
            data: {
              actorId: actor.id,
              action: "staff.deleted",
              entityType: "user",
              entityId: userId,
              metadata: { username: user.username },
            },
          });
          await tx.user.delete({ where: { id: userId } });
          return open.map((session) => session.id);
        });
        if (revokedIds.length > 0) {
          options.onSessionsRevoked?.(revokedIds);
        }
      } catch (error) {
        if (error instanceof StaffError) {
          throw error;
        }
        if (isForeignKey(error)) {
          throw new StaffError(
            "blocked",
            "لا يمكن حذف هذا الحساب لوجود سجلات مرتبطة. عطّله بدلاً من ذلك.",
          );
        }
        throw error;
      }
    },

    async resetPassword(
      actor: AuthUser,
      userId: string,
      password: string,
    ): Promise<void> {
      if (userId === actor.id) {
        throw new StaffError(
          "self_target",
          "غيّر كلمة مرورك من نموذج كلمة المرور",
        );
      }
      const passwordHash = await hashPassword(password);
      const revokedIds = await options.prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({ where: { id: userId } });
        if (!user || user.id === SYSTEM_USER_ID) {
          throw new StaffError("not_found", "الحساب غير موجود");
        }
        await tx.user.update({
          where: { id: userId },
          data: { passwordHash },
        });
        const revoked = await revokeAll(tx, userId);
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "staff.password.reset",
            entityType: "user",
            entityId: userId,
            metadata: { username: user.username },
          },
        });
        return revoked;
      });
      if (revokedIds.length > 0) {
        options.onSessionsRevoked?.(revokedIds);
      }
    },
  };
}

export type StaffService = ReturnType<typeof createStaffService>;
