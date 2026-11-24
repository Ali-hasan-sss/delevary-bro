import {
  CURRENCY,
  JOURNAL_SOURCE,
  type AccountCode,
  type JournalSourceType,
  type PostingKind,
} from "@delivery/shared";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";

type Tx = Prisma.TransactionClient | PrismaClient;

export type JournalLineInput = {
  accountCode: AccountCode;
  debit?: string;
  credit?: string;
  captainId?: string | null;
  orderId?: string | null;
  memo?: string | null;
};

export type PostJournalInput = {
  postingKind: PostingKind;
  sourceType: JournalSourceType;
  sourceId: string;
  description: string;
  createdById: string;
  lines: readonly JournalLineInput[];
  reversesEntryId?: string | null;
};

const accountCache = new Map<string, string>();

export async function accountIdByCode(
  tx: Tx,
  code: AccountCode,
): Promise<string> {
  const cached = accountCache.get(code);
  if (cached) {
    return cached;
  }
  const account = await tx.account.findUnique({ where: { code } });
  if (!account) {
    throw new Error(`account ${code} is missing from the chart`);
  }
  accountCache.set(code, account.id);
  return account.id;
}

export async function postJournal(
  tx: Tx,
  input: PostJournalInput,
): Promise<string> {
  if (input.lines.length < 2) {
    throw new Error("journal entry needs at least two lines");
  }
  let debitTotal = 0n;
  let creditTotal = 0n;
  const lines: Array<{
    accountId: string;
    debit: string;
    credit: string;
    currencyCode: string;
    captainId: string | null;
    orderId: string | null;
    memo: string | null;
  }> = [];
  for (const line of input.lines) {
    const debit = BigInt(line.debit ?? "0");
    const credit = BigInt(line.credit ?? "0");
    if ((debit > 0n && credit > 0n) || (debit === 0n && credit === 0n)) {
      throw new Error("each journal line must be debit or credit");
    }
    debitTotal += debit;
    creditTotal += credit;
    lines.push({
      accountId: await accountIdByCode(tx, line.accountCode),
      debit: debit.toString(),
      credit: credit.toString(),
      currencyCode: CURRENCY.code,
      captainId: line.captainId ?? null,
      orderId: line.orderId ?? null,
      memo: line.memo ?? null,
    });
  }
  if (debitTotal !== creditTotal || debitTotal === 0n) {
    throw new Error("journal entry is not balanced");
  }
  const entryId = randomUUID();
  await tx.journalEntry.create({
    data: {
      id: entryId,
      currencyCode: CURRENCY.code,
      postingKind: input.postingKind,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      description: input.description,
      reversesEntryId: input.reversesEntryId ?? null,
      createdById: input.createdById,
      lines: { create: lines },
    },
  });
  return entryId;
}

export { JOURNAL_SOURCE, randomUUID };
