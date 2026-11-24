export const CHART_OF_ACCOUNTS = [
  {
    code: "1100",
    name: "نقد الشركة",
    accountType: "ASSET",
    normalBalance: "DEBIT",
  },
  {
    code: "1200",
    name: "عهدة نقد لدى الكباتن",
    accountType: "ASSET",
    normalBalance: "DEBIT",
  },
  {
    code: "1300",
    name: "مشتريات طلبات قائمة",
    accountType: "ASSET",
    normalBalance: "DEBIT",
  },
  {
    code: "1400",
    name: "تحصيلات العملاء لدى الكباتن",
    accountType: "ASSET",
    normalBalance: "DEBIT",
  },
  {
    code: "2100",
    name: "أجر توصيل مستحق للكباتن",
    accountType: "LIABILITY",
    normalBalance: "CREDIT",
  },
  {
    code: "4100",
    name: "إيراد عمولة التوصيل",
    accountType: "REVENUE",
    normalBalance: "CREDIT",
  },
  {
    code: "6100",
    name: "مصاريف تشغيل الشركة",
    accountType: "EXPENSE",
    normalBalance: "DEBIT",
  },
  {
    code: "6200",
    name: "خسارة طلب ملغى بعد الشراء",
    accountType: "EXPENSE",
    normalBalance: "DEBIT",
  },
] as const;

export type AccountCode = (typeof CHART_OF_ACCOUNTS)[number]["code"];

export const JOURNAL_SOURCE = {
  custodyMovement: "CUSTODY_MOVEMENT",
  customerCollection: "CUSTOMER_COLLECTION",
  cashHandover: "CASH_HANDOVER",
  businessExpense: "BUSINESS_EXPENSE",
  settlementAdjustment: "SETTLEMENT_ADJUSTMENT",
  commissionSettlement: "COMMISSION_SETTLEMENT",
  journalEntry: "JOURNAL_ENTRY",
} as const;

export type JournalSourceType =
  (typeof JOURNAL_SOURCE)[keyof typeof JOURNAL_SOURCE];

export const POSTING_KINDS = [
  "CUSTODY_ISSUE",
  "ORDER_PURCHASE",
  "CUSTOMER_COLLECTION",
  "COLLECTION_HANDOVER",
  "CUSTODY_RETURN",
  "CAPTAIN_EARNING_PAYOUT",
  "COMMISSION_SETTLEMENT",
  "OPERATING_EXPENSE",
  "ORDER_LOSS",
  "SETTLEMENT_ADJUSTMENT",
  "REVERSAL",
] as const;

export type PostingKind = (typeof POSTING_KINDS)[number];

export const CUSTODY_MOVEMENT_TYPES = [
  "ISSUE",
  "PURCHASE",
  "RETURN",
  "CARRY_FORWARD",
  "REVERSAL",
] as const;

export const SYSTEM_USER_ID = "00000000-0000-4000-8000-000000000001";

export const COMPANY_SETTINGS_ID = "default";

export const BASE_COMMISSION_RULE = {
  id: "00000000-0000-4000-8000-000000000010",
  rate: "0.200000",
  priority: 0,
  effectiveFrom: "2026-01-01",
} as const;

export const STARTER_EQUIPMENT_TYPES = [
  { code: "BAG", name: "حقيبة" },
  { code: "UNIFORM", name: "زي" },
  { code: "HELMET", name: "خوذة" },
  { code: "LABEL", name: "عهدة عينية" },
] as const;
