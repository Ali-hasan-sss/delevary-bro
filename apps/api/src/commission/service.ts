import {
  pageWindow,
  selectCommissionRule,
  type AuthUser,
  type CommissionRuleView,
  type CommissionScope,
  type PageMeta,
} from "@delivery/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";

export class CommissionError extends Error {
  readonly code: "not_found" | "invalid_rate" | "already_closed" | "no_rule";

  constructor(code: CommissionError["code"], message: string) {
    super(message);
    this.name = "CommissionError";
    this.code = code;
  }
}

export function commissionStatus(code: CommissionError["code"]): number {
  if (code === "not_found") {
    return 404;
  }
  if (code === "already_closed" || code === "no_rule") {
    return 409;
  }
  return 400;
}

const ruleInclude = {
  captain: { include: { user: { select: { displayName: true } } } },
} satisfies Prisma.CommissionRuleInclude;

type RuleRow = Prisma.CommissionRuleGetPayload<{ include: typeof ruleInclude }>;

export type CreateCommissionInput = {
  scope: CommissionScope;
  captainId: string | null;
  rate: string;
  priority: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  note: string | null;
};

function dateOnly(value: Date): string {
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${month}-${day}`;
}

function dateAt(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function rateOf(value: Prisma.Decimal): string {
  return value.toFixed(6);
}

function toView(row: RuleRow): CommissionRuleView {
  return {
    id: row.id,
    scope: row.scope,
    captainId: row.captainId,
    captainName: row.captain?.user.displayName ?? null,
    rate: rateOf(row.rate),
    priority: row.priority,
    effectiveFrom: dateOnly(row.effectiveFrom),
    effectiveTo: row.effectiveTo ? dateOnly(row.effectiveTo) : null,
    createdAt: row.createdAt.toISOString(),
    note: row.note,
  };
}

function parseRate(value: string): string {
  if (!/^(?:0|1)(?:\.\d{1,6})?$/.test(value)) {
    throw new CommissionError("invalid_rate", "نسبة العمولة غير صالحة");
  }
  const [whole, fraction = ""] = value.split(".");
  const micros =
    Number(whole) * 1_000_000 + Number(fraction.padEnd(6, "0") || "0");
  if (!Number.isSafeInteger(micros) || micros > 1_000_000) {
    throw new CommissionError("invalid_rate", "نسبة العمولة غير صالحة");
  }
  const tail = String(micros % 1_000_000).padStart(6, "0");
  return `${whole === "1" ? "1" : "0"}.${tail}`;
}

export type CommissionService = {
  list(query: {
    page: number;
    pageSize: number;
    q: string;
    scope?: CommissionScope;
    state?: "open" | "closed";
  }): Promise<{ rules: CommissionRuleView[]; page: PageMeta }>;
  create(actor: AuthUser, input: CreateCommissionInput): Promise<CommissionRuleView>;
  close(
    actor: AuthUser,
    ruleId: string,
    effectiveTo: string,
  ): Promise<CommissionRuleView>;
  preview(input: {
    captainId: string;
    on: string;
  }): Promise<{ on: string; rule: CommissionRuleView }>;
};

export function createCommissionService(options: {
  prisma: PrismaClient;
}): CommissionService {
  return {
    async list(query) {
      const term = query.q.trim();
      const where: Prisma.CommissionRuleWhereInput = {
        ...(query.scope ? { scope: query.scope } : {}),
        ...(query.state === "open"
          ? { effectiveTo: null }
          : query.state === "closed"
            ? { effectiveTo: { not: null } }
            : {}),
        ...(term
          ? {
              OR: [
                { note: { contains: term, mode: "insensitive" } },
                {
                  captain: {
                    user: {
                      displayName: { contains: term, mode: "insensitive" },
                    },
                  },
                },
              ],
            }
          : {}),
      };
      const total = await options.prisma.commissionRule.count({ where });
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await options.prisma.commissionRule.findMany({
        where,
        include: ruleInclude,
        orderBy: [
          { scope: "asc" },
          { priority: "desc" },
          { effectiveFrom: "desc" },
          { id: "asc" },
        ],
        skip: window.skip,
        take: query.pageSize,
      });
      return { rules: rows.map(toView), page: window.meta };
    },

    async create(actor, input) {
      const rate = parseRate(input.rate);
      if (input.scope === "COMPANY" && input.captainId) {
        throw new CommissionError("invalid_rate", "قاعدة الشركة بلا كابتن");
      }
      if (input.scope === "CAPTAIN" && !input.captainId) {
        throw new CommissionError("invalid_rate", "قاعدة الكابتن تحتاج ملفًا");
      }
      if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
        throw new CommissionError("invalid_rate", "تاريخ النهاية قبل البداية");
      }
      if (input.captainId) {
        const captain = await options.prisma.captainProfile.findUnique({
          where: { id: input.captainId },
          select: { id: true },
        });
        if (!captain) {
          throw new CommissionError("not_found", "ملف الكابتن غير موجود");
        }
      }
      const created = await options.prisma.commissionRule.create({
        data: {
          scope: input.scope,
          captainId: input.scope === "CAPTAIN" ? input.captainId : null,
          rate,
          priority: input.priority,
          effectiveFrom: dateAt(input.effectiveFrom),
          effectiveTo: input.effectiveTo ? dateAt(input.effectiveTo) : null,
          note: input.note,
          createdById: actor.id,
        },
        include: ruleInclude,
      });
      await options.prisma.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "commission.rule.created",
          entityType: "commission_rule",
          entityId: created.id,
          metadata: {
            scope: created.scope,
            captainId: created.captainId,
            rate,
            priority: created.priority,
            effectiveFrom: input.effectiveFrom,
            effectiveTo: input.effectiveTo,
          },
        },
      });
      return toView(created);
    },

    async close(actor, ruleId, effectiveTo) {
      const current = await options.prisma.commissionRule.findUnique({
        where: { id: ruleId },
        include: ruleInclude,
      });
      if (!current) {
        throw new CommissionError("not_found", "قاعدة العمولة غير موجودة");
      }
      if (current.effectiveTo) {
        throw new CommissionError("already_closed", "القاعدة مقفلة بالفعل");
      }
      const start = dateOnly(current.effectiveFrom);
      if (effectiveTo < start) {
        throw new CommissionError("invalid_rate", "تاريخ النهاية قبل البداية");
      }
      const updated = await options.prisma.commissionRule.update({
        where: { id: ruleId },
        data: { effectiveTo: dateAt(effectiveTo) },
        include: ruleInclude,
      });
      await options.prisma.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "commission.rule.closed",
          entityType: "commission_rule",
          entityId: ruleId,
          metadata: { effectiveTo },
        },
      });
      return toView(updated);
    },

    async preview(input) {
      const captain = await options.prisma.captainProfile.findUnique({
        where: { id: input.captainId },
        select: { id: true },
      });
      if (!captain) {
        throw new CommissionError("not_found", "ملف الكابتن غير موجود");
      }
      const day = dateAt(input.on);
      const rows = await options.prisma.commissionRule.findMany({
        where: {
          effectiveFrom: { lte: day },
          AND: [
            { OR: [{ effectiveTo: null }, { effectiveTo: { gte: day } }] },
            {
              OR: [
                { scope: "COMPANY" },
                { scope: "CAPTAIN", captainId: captain.id },
              ],
            },
          ],
        },
        include: ruleInclude,
      });
      const chosen = selectCommissionRule(rows.map(toView), {
        captainId: captain.id,
        on: input.on,
      });
      if (!chosen) {
        throw new CommissionError("no_rule", "لا توجد قاعدة عمولة سارية");
      }
      const rule = rows.map(toView).find((item) => item.id === chosen.id);
      if (!rule) {
        throw new CommissionError("no_rule", "لا توجد قاعدة عمولة سارية");
      }
      return { on: input.on, rule };
    },
  };
}
