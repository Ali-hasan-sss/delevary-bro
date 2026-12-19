import {
  isStoreKind,
  pageWindow,
  type PageMeta,
  type StoreKind,
  type StoreView,
} from "@delivery/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";

export class StoreError extends Error {
  readonly code: "not_found" | "invalid_input";

  constructor(code: StoreError["code"], message: string) {
    super(message);
    this.name = "StoreError";
    this.code = code;
  }
}

export function storeStatus(code: StoreError["code"]): number {
  return code === "not_found" ? 404 : 400;
}

export type StoreInput = {
  name: string;
  kind: string;
  addressLine: string;
  phone?: string | null;
};

export type StoresService = {
  list(query: {
    page: number;
    pageSize: number;
    q: string;
    kind: string;
  }): Promise<{ stores: StoreView[]; page: PageMeta }>;
  create(actorId: string, input: StoreInput): Promise<StoreView>;
  update(id: string, input: StoreInput): Promise<StoreView>;
  remove(id: string): Promise<void>;
};

function text(value: string, label: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > max) {
    throw new StoreError("invalid_input", label);
  }
  return trimmed;
}

function phoneOf(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) {
    return null;
  }
  if (trimmed.length < 8 || trimmed.length > 32) {
    throw new StoreError("invalid_input", "رقم الهاتف غير صالح");
  }
  return trimmed;
}

function kindOf(value: string): StoreKind {
  if (!isStoreKind(value)) {
    throw new StoreError("invalid_input", "اختر نوع المتجر");
  }
  return value;
}

function viewOf(row: {
  id: string;
  name: string;
  kind: StoreKind;
  addressLine: string;
  phone: string | null;
  createdAt: Date;
  updatedAt: Date;
}): StoreView {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    addressLine: row.addressLine,
    phone: row.phone,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createStoresService(prisma: PrismaClient): StoresService {
  return {
    async list(query) {
      const where: Prisma.StoreWhereInput = {};
      if (query.kind && isStoreKind(query.kind)) {
        where.kind = query.kind;
      }
      const q = query.q.trim();
      if (q) {
        const digits = q.replace(/\D/g, "");
        where.OR = [
          { name: { contains: q, mode: "insensitive" } },
          { addressLine: { contains: q, mode: "insensitive" } },
          ...(digits ? [{ phone: { contains: digits } }] : []),
        ];
      }
      const total = await prisma.store.count({ where });
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await prisma.store.findMany({
        where,
        orderBy: [{ name: "asc" }, { createdAt: "desc" }],
        skip: window.skip,
        take: query.pageSize,
      });
      return { stores: rows.map(viewOf), page: window.meta };
    },

    async create(actorId, input) {
      const row = await prisma.store.create({
        data: {
          name: text(input.name, "أدخل اسم المتجر", 160),
          kind: kindOf(input.kind),
          addressLine: text(input.addressLine, "أدخل عنوان المتجر", 500),
          phone: phoneOf(input.phone),
          createdById: actorId,
        },
      });
      return viewOf(row);
    },

    async update(id, input) {
      const existing = await prisma.store.findUnique({ where: { id } });
      if (!existing) {
        throw new StoreError("not_found", "المتجر غير موجود");
      }
      const row = await prisma.store.update({
        where: { id },
        data: {
          name: text(input.name, "أدخل اسم المتجر", 160),
          kind: kindOf(input.kind),
          addressLine: text(input.addressLine, "أدخل عنوان المتجر", 500),
          phone: phoneOf(input.phone),
        },
      });
      return viewOf(row);
    },

    async remove(id) {
      const existing = await prisma.store.findUnique({ where: { id } });
      if (!existing) {
        throw new StoreError("not_found", "المتجر غير موجود");
      }
      await prisma.store.delete({ where: { id } });
    },
  };
}
