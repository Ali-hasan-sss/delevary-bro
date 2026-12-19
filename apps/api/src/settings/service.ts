import {
  BASE_COMMISSION_RULE,
  COMPANY_SETTINGS_ID,
  MoneyInputError,
  customerTotal,
  percentToRate,
  rateToPercent,
  type AuthUser,
} from "@delivery/shared";
import type { PrismaClient } from "../generated/prisma/index.js";

export class SettingsError extends Error {
  readonly code: "invalid_rate" | "invalid_fee" | "not_found";

  constructor(code: SettingsError["code"], message: string) {
    super(message);
    this.name = "SettingsError";
    this.code = code;
  }
}

export function settingsStatus(code: SettingsError["code"]): number {
  return code === "not_found" ? 404 : 400;
}

export type CompanySettingsView = {
  commissionPercent: string;
  orderBaseFee: string;
  stopFee: string;
  waitBlockFee: string;
};

function percentOf(rate: { toFixed: (digits: number) => string }): string {
  return rateToPercent(rate.toFixed(6));
}

function pounds(value: { toFixed: (digits: number) => string }): string {
  return value.toFixed(0);
}

function assertFee(value: string, label: string): string {
  try {
    customerTotal("0", value);
  } catch (error) {
    if (error instanceof MoneyInputError) {
      throw new SettingsError("invalid_fee", label);
    }
    throw error;
  }
  return value;
}

function viewOf(row: {
  commissionRate: { toFixed: (digits: number) => string };
  orderBaseFee: { toFixed: (digits: number) => string };
  stopFee: { toFixed: (digits: number) => string };
  waitBlockFee: { toFixed: (digits: number) => string };
}): CompanySettingsView {
  return {
    commissionPercent: percentOf(row.commissionRate),
    orderBaseFee: pounds(row.orderBaseFee),
    stopFee: pounds(row.stopFee),
    waitBlockFee: pounds(row.waitBlockFee),
  };
}

export function createSettingsService(options: { prisma: PrismaClient }) {
  return {
    async get(): Promise<CompanySettingsView> {
      const row = await options.prisma.companySettings.findUnique({
        where: { id: COMPANY_SETTINGS_ID },
      });
      if (!row) {
        throw new SettingsError("not_found", "إعدادات الشركة غير موجودة");
      }
      return viewOf(row);
    },

    async update(
      actor: AuthUser,
      input: {
        commissionPercent?: string;
        orderBaseFee?: string;
        stopFee?: string;
        waitBlockFee?: string;
      },
    ): Promise<CompanySettingsView> {
      const data: {
        commissionRate?: string;
        orderBaseFee?: string;
        stopFee?: string;
        waitBlockFee?: string;
        updatedById: string;
      } = { updatedById: actor.id };
      if (input.commissionPercent !== undefined) {
        const rate = percentToRate(input.commissionPercent);
        if (!rate) {
          throw new SettingsError("invalid_rate", "النسبة من 0 إلى 100");
        }
        data.commissionRate = rate;
      }
      if (input.orderBaseFee !== undefined) {
        data.orderBaseFee = assertFee(input.orderBaseFee, "تحقق من السعر الأساسي");
      }
      if (input.stopFee !== undefined) {
        data.stopFee = assertFee(input.stopFee, "تحقق من سعر نقطة التوقف");
      }
      if (input.waitBlockFee !== undefined) {
        data.waitBlockFee = assertFee(
          input.waitBlockFee,
          "تحقق من ثمن الانتظار",
        );
      }
      if (
        data.commissionRate === undefined &&
        data.orderBaseFee === undefined &&
        data.stopFee === undefined &&
        data.waitBlockFee === undefined
      ) {
        throw new SettingsError("invalid_fee", "لا يوجد ما يُحفظ");
      }
      const updated = await options.prisma.$transaction(async (tx) => {
        const row = await tx.companySettings.update({
          where: { id: COMPANY_SETTINGS_ID },
          data,
        });
        if (data.commissionRate) {
          await tx.commissionRule.updateMany({
            where: { id: BASE_COMMISSION_RULE.id },
            data: { rate: data.commissionRate },
          });
          await tx.auditEvent.create({
            data: {
              actorId: actor.id,
              action: "settings.commission.updated",
              entityType: "company_settings",
              entityId: BASE_COMMISSION_RULE.id,
              metadata: { commissionRate: data.commissionRate },
            },
          });
        }
        if (
          data.orderBaseFee !== undefined ||
          data.stopFee !== undefined ||
          data.waitBlockFee !== undefined
        ) {
          await tx.auditEvent.create({
            data: {
              actorId: actor.id,
              action: "settings.delivery.updated",
              entityType: "company_settings",
              entityId: BASE_COMMISSION_RULE.id,
              metadata: {
                orderBaseFee: data.orderBaseFee ?? pounds(row.orderBaseFee),
                stopFee: data.stopFee ?? pounds(row.stopFee),
                waitBlockFee: data.waitBlockFee ?? pounds(row.waitBlockFee),
              },
            },
          });
        }
        return row;
      });
      return viewOf(updated);
    },
  };
}

export type SettingsService = ReturnType<typeof createSettingsService>;
