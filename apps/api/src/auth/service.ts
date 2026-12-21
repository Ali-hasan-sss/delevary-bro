import { randomBytes, randomUUID } from "node:crypto";
import {
  PERMISSIONS,
  ROLE_KEYS,
  SYSTEM_USER_ID,
  pageWindow,
  type AuthPlatform,
  type AuthSuccess,
  type AuthUser,
  type OwnProfile,
  type PageMeta,
  type PermissionKey,
  type RoleKey,
} from "@delivery/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";
import { AuthError } from "./errors.js";
import { hashPassword, passwordMatches } from "./passwords.js";
import { LoginRateLimiter } from "./rate-limit.js";
import {
  hashToken,
  newRefreshToken,
  readAccessToken,
  signAccessToken,
} from "./tokens.js";

const userInclude = {
  roleLinks: {
    include: {
      role: {
        include: {
          permissions: { include: { permission: true } },
        },
      },
    },
  },
} satisfies Prisma.UserInclude;

type UserWithAccess = Prisma.UserGetPayload<{ include: typeof userInclude }>;

const permissionKeys = new Set<string>(
  PERMISSIONS.map((permission) => permission.key),
);
const roleKeys = new Set<string>(ROLE_KEYS);

function isRoleKey(value: string): value is RoleKey {
  return roleKeys.has(value);
}

function isPermissionKey(value: string): value is PermissionKey {
  return permissionKeys.has(value);
}

export type AuthPrincipal = {
  sessionId: string;
  user: AuthUser;
};

export type LoginInput = {
  phone: string;
  password: string;
  platform: AuthPlatform;
  deviceId?: string;
  deviceName?: string;
};

export type RequestMeta = {
  ipAddress: string;
  userAgent: string | null;
};

export type AuthServiceOptions = {
  prisma: PrismaClient;
  secret: string;
  accessTtlSeconds: number;
  refreshTtlSeconds: number;
  maxAttempts?: number;
  windowMs?: number;
  now?: () => Date;
  onSessionsRevoked?: (sessionIds: readonly string[]) => void;
};

type AuditStore = PrismaClient | Prisma.TransactionClient;

function toAuthUser(user: UserWithAccess): AuthUser {
  const roles: RoleKey[] = [];
  const permissions = new Set<PermissionKey>();
  for (const link of user.roleLinks) {
    if (isRoleKey(link.role.key)) {
      roles.push(link.role.key);
    }
    for (const grant of link.role.permissions) {
      if (isPermissionKey(grant.permission.key)) {
        permissions.add(grant.permission.key);
      }
    }
  }
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    roles,
    permissions: [...permissions],
  };
}

function isUniqueConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

export function createAuthService(options: AuthServiceOptions) {
  const now = options.now ?? (() => new Date());
  const limiter = new LoginRateLimiter(
    options.maxAttempts ?? 5,
    options.windowMs ?? 15 * 60 * 1000,
  );
  let decoy: Promise<string> | null = null;

  function decoyHash(): Promise<string> {
    decoy ??= hashPassword(randomBytes(32).toString("base64url"));
    return decoy;
  }

  async function writeAudit(
    store: AuditStore,
    event: {
      actorId: string | null;
      action: string;
      entityType: string;
      entityId: string;
      username: string;
      reason?: string;
    },
  ): Promise<void> {
    await store.auditEvent.create({
      data: {
        actorId: event.actorId,
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId,
        metadata: {
          username: event.username,
          ...(event.reason ? { reason: event.reason } : {}),
        },
      },
    });
  }

  function issueTokens(
    userId: string,
    sessionId: string,
    deviceId: string,
    refreshToken: string,
    refreshExpiresAt: Date,
  ): AuthSuccess["tokens"] {
    const issuedAt = now();
    return {
      accessToken: signAccessToken(
        { sub: userId, sid: sessionId },
        options.secret,
        options.accessTtlSeconds,
        issuedAt.getTime(),
      ),
      refreshToken,
      accessExpiresAt: new Date(
        issuedAt.getTime() + options.accessTtlSeconds * 1000,
      ).toISOString(),
      refreshExpiresAt: refreshExpiresAt.toISOString(),
      deviceId,
    };
  }

  async function openSession(
    user: UserWithAccess,
    input: LoginInput,
    meta: RequestMeta,
  ): Promise<AuthSuccess> {
    const issuedAt = now();
    const refreshExpiresAt = new Date(
      issuedAt.getTime() + options.refreshTtlSeconds * 1000,
    );
    const refreshToken = newRefreshToken();
    const deviceName = (
      input.deviceName ?? defaultDeviceName(input.platform)
    ).slice(0, 120);
    try {
      const opened = await options.prisma.$transaction(async (tx) => {
        const existing =
          input.deviceId === undefined
            ? null
            : await tx.device.findFirst({
                where: {
                  id: input.deviceId,
                  userId: user.id,
                  revokedAt: null,
                },
              });
        const device =
          existing ??
          (await tx.device.create({
            data: {
              userId: user.id,
              name: deviceName,
              platform: input.platform,
              lastSeenAt: issuedAt,
            },
          }));
        if (existing) {
          await tx.device.update({
            where: { id: existing.id },
            data: { lastSeenAt: issuedAt },
          });
          await tx.session.updateMany({
            where: { deviceId: existing.id, revokedAt: null },
            data: { revokedAt: issuedAt },
          });
        }
        const session = await tx.session.create({
          data: {
            userId: user.id,
            deviceId: device.id,
            refreshTokenHash: hashToken(refreshToken),
            familyId: randomUUID(),
            expiresAt: refreshExpiresAt,
            userAgent: meta.userAgent,
            ipAddress: meta.ipAddress,
          },
        });
        await writeAudit(tx, {
          actorId: user.id,
          action: "auth.login.succeeded",
          entityType: "session",
          entityId: session.id,
          username: user.username,
        });
        return { sessionId: session.id, deviceId: device.id };
      });
      return {
        user: toAuthUser(user),
        tokens: issueTokens(
          user.id,
          opened.sessionId,
          opened.deviceId,
          refreshToken,
          refreshExpiresAt,
        ),
      };
    } catch (error) {
      if (isUniqueConflict(error)) {
        throw new AuthError("session_expired");
      }
      throw error;
    }
  }

  return {
    async login(input: LoginInput, meta: RequestMeta): Promise<AuthSuccess> {
      const key = `${meta.ipAddress}\n${input.phone}`;
      const instant = now().getTime();
      if (limiter.blocked(key, instant)) {
        throw new AuthError("rate_limited");
      }
      const user = await options.prisma.user.findUnique({
        where: { phone: input.phone },
        include: userInclude,
      });
      const matches = user
        ? await passwordMatches(input.password, user.passwordHash)
        : await passwordMatches(input.password, await decoyHash());
      if (!user || !matches) {
        await writeAudit(options.prisma, {
          actorId: user?.id ?? null,
          action: "auth.login.failed",
          entityType: "user",
          entityId: user?.id ?? SYSTEM_USER_ID,
          username: user?.username ?? input.phone,
          reason: "invalid_credentials",
        });
        limiter.hit(key, instant);
        throw new AuthError("invalid_credentials");
      }
      if (user.status !== "ACTIVE") {
        await writeAudit(options.prisma, {
          actorId: user.id,
          action: "auth.login.failed",
          entityType: "user",
          entityId: user.id,
          username: user.username,
          reason: "account_unavailable",
        });
        limiter.hit(key, instant);
        throw new AuthError("account_unavailable");
      }
      limiter.reset(key);
      return openSession(user, input, meta);
    },

    async refresh(
      refreshToken: string,
      meta: RequestMeta,
    ): Promise<AuthSuccess> {
      const currentHash = hashToken(refreshToken);
      const outcome = await options.prisma
        .$transaction(async (tx) => {
          const current = await tx.session.findUnique({
            where: { refreshTokenHash: currentHash },
            include: { user: { include: userInclude }, device: true },
          });
          if (!current) {
            return {
              ok: false as const,
              code: "session_expired" as const,
              revokedSessionIds: [],
            };
          }
          if (
            current.revokedAt !== null ||
            current.replacedBySessionId !== null
          ) {
            const active = await tx.session.findMany({
              where: { familyId: current.familyId, revokedAt: null },
              select: { id: true },
            });
            const revokedSessionIds = active.map((session) => session.id);
            if (revokedSessionIds.length > 0) {
              await tx.session.updateMany({
                where: { id: { in: revokedSessionIds } },
                data: { revokedAt: now() },
              });
            }
            await writeAudit(tx, {
              actorId: current.userId,
              action: "auth.session.reuse",
              entityType: "session",
              entityId: current.id,
              username: current.user.username,
              reason: "refresh_reuse",
            });
            return {
              ok: false as const,
              code: "session_expired" as const,
              revokedSessionIds,
            };
          }
          if (
            current.expiresAt <= now() ||
            current.device.revokedAt !== null ||
            current.user.status !== "ACTIVE"
          ) {
            await tx.session.update({
              where: { id: current.id },
              data: { revokedAt: now() },
            });
            return {
              ok: false as const,
              code:
                current.user.status === "ACTIVE"
                  ? ("session_expired" as const)
                  : ("account_unavailable" as const),
              revokedSessionIds: [current.id],
            };
          }
          const issuedAt = now();
          const refreshExpiresAt = new Date(
            issuedAt.getTime() + options.refreshTtlSeconds * 1000,
          );
          const nextRefresh = newRefreshToken();
          await tx.session.update({
            where: { id: current.id },
            data: { revokedAt: issuedAt },
          });
          const next = await tx.session.create({
            data: {
              userId: current.userId,
              deviceId: current.deviceId,
              refreshTokenHash: hashToken(nextRefresh),
              familyId: current.familyId,
              expiresAt: refreshExpiresAt,
              userAgent: meta.userAgent,
              ipAddress: meta.ipAddress,
            },
          });
          await tx.session.update({
            where: { id: current.id },
            data: { replacedBySessionId: next.id },
          });
          await tx.device.update({
            where: { id: current.deviceId },
            data: { lastSeenAt: issuedAt },
          });
          await writeAudit(tx, {
            actorId: current.userId,
            action: "auth.session.refreshed",
            entityType: "session",
            entityId: next.id,
            username: current.user.username,
          });
          return {
            ok: true as const,
            user: toAuthUser(current.user),
            sessionId: next.id,
            deviceId: current.deviceId,
            refreshToken: nextRefresh,
            refreshExpiresAt,
            revokedSessionId: current.id,
          };
        })
        .catch((error: unknown) => {
          if (isUniqueConflict(error)) {
            throw new AuthError("session_expired");
          }
          throw error;
        });
      if (!outcome.ok) {
        options.onSessionsRevoked?.(outcome.revokedSessionIds);
        throw new AuthError(outcome.code);
      }
      options.onSessionsRevoked?.([outcome.revokedSessionId]);
      return {
        user: outcome.user,
        tokens: issueTokens(
          outcome.user.id,
          outcome.sessionId,
          outcome.deviceId,
          outcome.refreshToken,
          outcome.refreshExpiresAt,
        ),
      };
    },

    async logout(principal: AuthPrincipal): Promise<void> {
      const revoked = await options.prisma.$transaction(async (tx) => {
        const current = await tx.session.findUnique({
          where: { id: principal.sessionId },
        });
        if (!current || current.revokedAt !== null) {
          return false;
        }
        await tx.session.update({
          where: { id: current.id },
          data: { revokedAt: now() },
        });
        await writeAudit(tx, {
          actorId: principal.user.id,
          action: "auth.logout",
          entityType: "session",
          entityId: current.id,
          username: principal.user.username,
        });
        return true;
      });
      if (revoked) {
        options.onSessionsRevoked?.([principal.sessionId]);
      }
    },

    async authenticate(
      token: string | undefined,
    ): Promise<AuthPrincipal | null> {
      if (!token) {
        return null;
      }
      const claims = readAccessToken(token, options.secret, now().getTime());
      if (!claims) {
        return null;
      }
      const session = await options.prisma.session.findUnique({
        where: { id: claims.sid },
        include: { user: { include: userInclude } },
      });
      if (
        !session ||
        session.userId !== claims.sub ||
        session.revokedAt !== null ||
        session.expiresAt <= now() ||
        session.user.status !== "ACTIVE"
      ) {
        return null;
      }
      return { sessionId: session.id, user: toAuthUser(session.user) };
    },

    async profile(principal: AuthPrincipal): Promise<OwnProfile> {
      const user = await options.prisma.user.findUnique({
        where: { id: principal.user.id },
        select: { displayName: true, phone: true, username: true },
      });
      if (!user) {
        throw new AuthError("session_expired");
      }
      return {
        displayName: user.displayName,
        phone: user.phone ?? "",
        username: user.username,
      };
    },

    async updateProfile(
      principal: AuthPrincipal,
      input: { displayName: string; phone: string },
    ): Promise<OwnProfile> {
      const taken = await options.prisma.user.findFirst({
        where: {
          phone: input.phone,
          id: { not: principal.user.id },
        },
        select: { id: true },
      });
      if (taken) {
        throw new AuthError("phone_taken");
      }
      try {
        const user = await options.prisma.user.update({
          where: { id: principal.user.id },
          data: { displayName: input.displayName, phone: input.phone },
          select: { displayName: true, phone: true, username: true },
        });
        await writeAudit(options.prisma, {
          actorId: principal.user.id,
          action: "auth.profile.updated",
          entityType: "user",
          entityId: principal.user.id,
          username: user.username,
        });
        return {
          displayName: user.displayName,
          phone: user.phone ?? "",
          username: user.username,
        };
      } catch (error) {
        if (isUniqueConflict(error)) {
          throw new AuthError("phone_taken");
        }
        throw error;
      }
    },

    async changePassword(
      principal: AuthPrincipal,
      currentPassword: string,
      newPassword: string,
    ): Promise<void> {
      const user = await options.prisma.user.findUnique({
        where: { id: principal.user.id },
      });
      if (
        !user ||
        user.status !== "ACTIVE" ||
        !(await passwordMatches(currentPassword, user.passwordHash))
      ) {
        throw new AuthError("password_rejected");
      }
      if (await passwordMatches(newPassword, user.passwordHash)) {
        throw new AuthError("password_unchanged");
      }
      const passwordHash = await hashPassword(newPassword);
      const revokedIds = await options.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { passwordHash },
        });
        const others = await tx.session.findMany({
          where: {
            userId: user.id,
            revokedAt: null,
            id: { not: principal.sessionId },
          },
          select: { id: true },
        });
        if (others.length > 0) {
          await tx.session.updateMany({
            where: { id: { in: others.map((session) => session.id) } },
            data: { revokedAt: now() },
          });
        }
        await writeAudit(tx, {
          actorId: user.id,
          action: "auth.password.changed",
          entityType: "user",
          entityId: user.id,
          username: user.username,
        });
        return others.map((session) => session.id);
      });
      if (revokedIds.length > 0) {
        options.onSessionsRevoked?.(revokedIds);
      }
    },

    async securityEvents(query: {
      page: number;
      pageSize: number;
      q: string;
    }): Promise<{
      events: { id: string; action: string; createdAt: string }[];
      page: PageMeta;
    }> {
      const term = query.q.trim();
      const where: Prisma.AuditEventWhereInput = {
        AND: [
          { action: { startsWith: "auth." } },
          ...(term
            ? [{ action: { contains: term, mode: "insensitive" as const } }]
            : []),
        ],
      };
      const total = await options.prisma.auditEvent.count({ where });
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await options.prisma.auditEvent.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: window.skip,
        take: query.pageSize,
        select: { id: true, action: true, createdAt: true },
      });
      return {
        events: rows.map((row) => ({
          id: row.id,
          action: row.action,
          createdAt: row.createdAt.toISOString(),
        })),
        page: window.meta,
      };
    },
  };
}

function defaultDeviceName(platform: AuthPlatform): string {
  if (platform === "web") {
    return "متصفح";
  }
  return "تطبيق الموبايل";
}

export type AuthService = ReturnType<typeof createAuthService>;
