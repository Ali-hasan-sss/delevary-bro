import {
  CUSTOMER_CHURNED_IDLE_DAYS,
  CUSTOMER_CHURNED_MIN_ORDERS,
  CUSTOMER_LIST_FILTERS,
  normalizePhone,
  pageWindow,
  summarizePurchases,
  type AuthUser,
  type CustomerAddressView,
  type CustomerDetail,
  type CustomerListFilter,
  type CustomerListItem,
  type CustomerOrderHistoryItem,
  type CustomerPhoneView,
  type CustomerSearchHit,
  type PageMeta,
} from "@delivery/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";

type Tx = Prisma.TransactionClient;

export class CustomerError extends Error {
  readonly code:
    | "not_found"
    | "forbidden"
    | "invalid_input"
    | "conflict"
    | "in_use";

  constructor(code: CustomerError["code"], message: string) {
    super(message);
    this.name = "CustomerError";
    this.code = code;
  }
}

export function customerStatus(code: CustomerError["code"]): number {
  if (code === "not_found") {
    return 404;
  }
  if (code === "forbidden") {
    return 403;
  }
  if (code === "conflict" || code === "in_use") {
    return 409;
  }
  return 400;
}

function blank(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

function initialsOf(name: string | null, phone: string): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]!.slice(0, 1)}${parts[1]!.slice(0, 1)}`.toUpperCase();
  }
  if (parts.length === 1 && parts[0]!.length > 0) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return phone.slice(-2) || "?";
}

function toAddressView(row: {
  id: string;
  label: string | null;
  areaLabel: string | null;
  addressLine: string | null;
  latitude: { toNumber(): number } | null;
  longitude: { toNumber(): number } | null;
  isDefault: boolean;
}): CustomerAddressView {
  return {
    id: row.id,
    label: row.label,
    areaLabel: row.areaLabel,
    addressLine: row.addressLine,
    latitude: row.latitude ? row.latitude.toNumber() : null,
    longitude: row.longitude ? row.longitude.toNumber() : null,
    isDefault: row.isDefault,
  };
}

function toPhoneView(row: {
  id: string;
  phone: string;
  label: string | null;
  isPrimary: boolean;
}): CustomerPhoneView {
  return {
    id: row.id,
    phone: row.phone,
    label: row.label,
    isPrimary: row.isPrimary,
  };
}

function primaryPhone(
  phones: Array<{ phone: string; isPrimary: boolean }>,
): string {
  return (
    phones.find((row) => row.isPrimary)?.phone ?? phones[0]?.phone ?? ""
  );
}

function requireManage(actor: AuthUser): void {
  if (!actor.permissions.includes("customers.manage")) {
    throw new CustomerError("forbidden", "ليست لديك صلاحية إدارة الزبائن");
  }
}

function requireRead(actor: AuthUser): void {
  if (
    !actor.permissions.includes("customers.read") &&
    !actor.permissions.includes("customers.manage") &&
    !actor.permissions.includes("orders.create")
  ) {
    throw new CustomerError("forbidden", "ليست لديك صلاحية قراءة الزبائن");
  }
}

function firstWord(value: string | null | undefined): string | null {
  const word = value?.trim().split(/\s+/).filter(Boolean)[0] ?? "";
  return word.length > 0 ? word : null;
}

async function ensurePhoneOnCustomer(
  tx: Tx,
  customerId: string,
  phone: string,
): Promise<void> {
  const existing = await tx.customerPhone.findUnique({ where: { phone } });
  if (existing) {
    if (existing.customerId !== customerId) {
      throw new CustomerError(
        "conflict",
        "هذا الرقم مسجّل لزبون آخر",
      );
    }
    return;
  }
  const count = await tx.customerPhone.count({ where: { customerId } });
  await tx.customerPhone.create({
    data: {
      customerId,
      phone,
      isPrimary: count === 0,
    },
  });
}

/** Find or create customer + phone + address while creating an order. */
export async function ensureCustomerForOrder(
  tx: Tx,
  input: {
    actorId: string;
    phone: string;
    name: string | null;
    areaLabel: string | null;
    addressLine: string | null;
    addressLabel?: string | null;
    latitude: number | null;
    longitude: number | null;
    customerId?: string | null;
    customerAddressId?: string | null;
  },
): Promise<{ customerId: string; customerAddressId: string | null }> {
  const phoneOwner = await tx.customerPhone.findUnique({
    where: { phone: input.phone },
  });

  let customerId: string;

  if (input.customerId) {
    const customer = await tx.customer.findUnique({
      where: { id: input.customerId },
    });
    if (!customer) {
      throw new CustomerError("not_found", "الزبون غير موجود");
    }
    if (phoneOwner && phoneOwner.customerId !== customer.id) {
      throw new CustomerError("conflict", "هذا الرقم مسجّل لزبون آخر");
    }
    await ensurePhoneOnCustomer(tx, customer.id, input.phone);
    if (input.name && input.name !== customer.name) {
      await tx.customer.update({
        where: { id: customer.id },
        data: { name: input.name },
      });
    }
    customerId = customer.id;
  } else if (phoneOwner) {
    customerId = phoneOwner.customerId;
    if (input.name) {
      const current = await tx.customer.findUniqueOrThrow({
        where: { id: customerId },
      });
      if (input.name !== current.name) {
        await tx.customer.update({
          where: { id: customerId },
          data: { name: input.name },
        });
      }
    }
  } else {
    const created = await tx.customer.create({
      data: {
        name: input.name,
        createdById: input.actorId,
        phones: {
          create: { phone: input.phone, isPrimary: true },
        },
      },
    });
    customerId = created.id;
  }

  let addressId = input.customerAddressId ?? null;
  if (addressId) {
    const address = await tx.customerAddress.findFirst({
      where: { id: addressId, customerId },
    });
    if (!address) {
      throw new CustomerError("not_found", "عنوان الزبون غير موجود");
    }
  } else if (input.addressLine || input.areaLabel) {
    const addressLine = blank(input.addressLine);
    const areaLabel =
      blank(input.areaLabel) ?? firstWord(addressLine);
    const addressLabel =
      blank(input.addressLabel) ?? (addressLine || areaLabel ? "المنزل" : null);
    const existing = await tx.customerAddress.findFirst({
      where: {
        customerId,
        addressLine,
        areaLabel,
      },
    });
    if (existing) {
      addressId = existing.id;
    } else {
      const count = await tx.customerAddress.count({ where: { customerId } });
      const created = await tx.customerAddress.create({
        data: {
          customerId,
          label: addressLabel,
          areaLabel,
          addressLine,
          latitude:
            input.latitude === null ? null : input.latitude.toFixed(6),
          longitude:
            input.longitude === null ? null : input.longitude.toFixed(6),
          isDefault: count === 0,
        },
      });
      addressId = created.id;
    }
  }

  return { customerId, customerAddressId: addressId };
}

export type CustomersService = ReturnType<typeof createCustomersService>;

export function createCustomersService(deps: { prisma: PrismaClient }) {
  const { prisma } = deps;

  const phoneOrder = [
    { isPrimary: "desc" as const },
    { createdAt: "asc" as const },
  ];

  async function detailOf(id: string): Promise<CustomerDetail> {
    const row = await prisma.customer.findUnique({
      where: { id },
      include: {
        phones: { orderBy: phoneOrder },
        addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] },
        _count: { select: { orders: true } },
      },
    });
    if (!row) {
      throw new CustomerError("not_found", "الزبون غير موجود");
    }
    return {
      id: row.id,
      name: row.name,
      phone: primaryPhone(row.phones),
      phones: row.phones.map(toPhoneView),
      notes: row.notes,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      addresses: row.addresses.map(toAddressView),
      orderCount: row._count.orders,
    };
  }

  function searchWhere(qRaw: string): Prisma.CustomerWhereInput {
    const q = qRaw.trim();
    if (q.length === 0) {
      return {};
    }
    const digits = q.replace(/\D/g, "");
    return {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        ...(digits
          ? [{ phones: { some: { phone: { contains: digits } } } }]
          : []),
      ],
    };
  }

  const listInclude = {
    phones: { orderBy: phoneOrder },
    _count: { select: { addresses: true, orders: true } },
    orders: {
      orderBy: { createdAt: "desc" as const },
      take: 1,
      select: { createdAt: true },
    },
  } satisfies Prisma.CustomerInclude;

  function toListItem(
    row: Prisma.CustomerGetPayload<{ include: typeof listInclude }>,
  ): CustomerListItem {
    return {
      id: row.id,
      name: row.name,
      phone: primaryPhone(row.phones),
      phones: row.phones.map((item) => item.phone),
      notes: row.notes,
      addressCount: row._count.addresses,
      orderCount: row._count.orders,
      lastOrderAt: row.orders[0]?.createdAt.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async function listChurned(
    where: Prisma.CustomerWhereInput,
    page: number,
    pageSize: number,
  ): Promise<{ customers: CustomerListItem[]; page: PageMeta }> {
    const weekAgo = new Date(
      Date.now() - CUSTOMER_CHURNED_IDLE_DAYS * 24 * 60 * 60 * 1000,
    );
    const matched = await prisma.customer.findMany({
      where,
      select: { id: true },
    });
    const matchedIds = matched.map((row) => row.id);
    if (matchedIds.length === 0) {
      const empty = pageWindow(0, page, pageSize);
      return { customers: [], page: empty.meta };
    }
    const groups = await prisma.order.groupBy({
      by: ["customerId"],
      where: { customerId: { in: matchedIds } },
      _count: { _all: true },
      _max: { createdAt: true },
    });
    const churnedIds = groups
      .filter(
        (group) =>
          group.customerId !== null &&
          group._count._all >= CUSTOMER_CHURNED_MIN_ORDERS &&
          group._max.createdAt !== null &&
          group._max.createdAt <= weekAgo,
      )
      .sort((a, b) => {
        const aTime = a._max.createdAt?.getTime() ?? 0;
        const bTime = b._max.createdAt?.getTime() ?? 0;
        if (aTime !== bTime) {
          return aTime - bTime;
        }
        return b._count._all - a._count._all;
      })
      .map((group) => group.customerId as string);
    const window = pageWindow(churnedIds.length, page, pageSize);
    const pageIds = churnedIds.slice(window.skip, window.skip + pageSize);
    if (pageIds.length === 0) {
      return { customers: [], page: window.meta };
    }
    const rows = await prisma.customer.findMany({
      where: { id: { in: pageIds } },
      include: listInclude,
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return {
      customers: pageIds.flatMap((id) => {
        const row = byId.get(id);
        return row ? [toListItem(row)] : [];
      }),
      page: window.meta,
    };
  }

  return {
    async list(
      actor: AuthUser,
      query: {
        page: number;
        pageSize: number;
        q: string;
        filter: CustomerListFilter;
      },
    ): Promise<{ customers: CustomerListItem[]; page: PageMeta }> {
      requireRead(actor);
      const filter = CUSTOMER_LIST_FILTERS.includes(query.filter)
        ? query.filter
        : "all";
      const where = searchWhere(query.q);
      if (filter === "churned") {
        return listChurned(where, query.page, query.pageSize);
      }
      const total = await prisma.customer.count({ where });
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await prisma.customer.findMany({
        where,
        include: listInclude,
        orderBy:
          filter === "top"
            ? [
                { orders: { _count: "desc" } },
                { updatedAt: "desc" },
                { id: "asc" },
              ]
            : [{ updatedAt: "desc" }, { id: "asc" }],
        skip: window.skip,
        take: query.pageSize,
      });
      return {
        customers: rows.map(toListItem),
        page: window.meta,
      };
    },

    async listOrders(
      actor: AuthUser,
      customerId: string,
      query: { page: number; pageSize: number },
    ): Promise<{ orders: CustomerOrderHistoryItem[]; page: PageMeta }> {
      requireRead(actor);
      const exists = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { id: true },
      });
      if (!exists) {
        throw new CustomerError("not_found", "الزبون غير موجود");
      }
      const where = { customerId };
      const total = await prisma.order.count({ where });
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await prisma.order.findMany({
        where,
        include: {
          currentSnapshot: true,
          items: { orderBy: { sortOrder: "asc" }, select: { description: true } },
          assignedCaptain: {
            include: { user: { select: { displayName: true } } },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: window.skip,
        take: query.pageSize,
      });
      return {
        orders: rows.map((order) => ({
          id: order.id,
          code: order.code,
          status: order.status,
          purchaseSummary: summarizePurchases(order.items),
          areaLabel: order.areaLabel,
          deliveryFee: order.currentSnapshot
            ? order.currentSnapshot.deliveryFee.toFixed(0)
            : null,
          customerTotal: order.currentSnapshot
            ? order.currentSnapshot.customerTotal.toFixed(0)
            : null,
          assignedCaptainName:
            order.assignedCaptain?.user.displayName ?? null,
          createdAt: order.createdAt.toISOString(),
        })),
        page: window.meta,
      };
    },

    async lookupByPhone(
      actor: AuthUser,
      phoneRaw: string,
    ): Promise<CustomerDetail | null> {
      requireRead(actor);
      const phone = normalizePhone(phoneRaw);
      if (!phone) {
        throw new CustomerError("invalid_input", "رقم الهاتف غير صالح");
      }
      const row = await prisma.customerPhone.findUnique({
        where: { phone },
        select: { customerId: true },
      });
      if (!row) {
        return null;
      }
      return detailOf(row.customerId);
    },

    async searchByName(
      actor: AuthUser,
      qRaw: string,
    ): Promise<CustomerSearchHit[]> {
      requireRead(actor);
      const q = qRaw.trim();
      if (q.length < 1) {
        return [];
      }
      const rows = await prisma.customer.findMany({
        where: { name: { contains: q, mode: "insensitive" } },
        include: {
          phones: { orderBy: phoneOrder },
          addresses: {
            orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
            take: 1,
          },
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: 20,
      });
      return rows.map((row) => {
        const phone = primaryPhone(row.phones);
        const address = row.addresses[0] ?? null;
        return {
          id: row.id,
          name: row.name,
          phone,
          phones: row.phones.map((item) => item.phone),
          initials: initialsOf(row.name, phone),
          addressLabel:
            address?.label ?? address?.areaLabel ?? null,
          addressLine: address?.addressLine ?? null,
        };
      });
    },

    async suggestByPhone(
      actor: AuthUser,
      phoneRaw: string,
    ): Promise<CustomerSearchHit[]> {
      requireRead(actor);
      const digits = phoneRaw.replace(/\D/g, "");
      if (digits.length < 8) {
        return [];
      }
      const rows = await prisma.customerPhone.findMany({
        where: { phone: { startsWith: digits } },
        include: {
          customer: {
            include: {
              phones: { orderBy: phoneOrder },
              addresses: {
                orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
                take: 1,
              },
            },
          },
        },
        orderBy: [{ phone: "asc" }],
        take: 20,
      });
      return rows.map((row) => {
        const address = row.customer.addresses[0] ?? null;
        return {
          id: row.customerId,
          name: row.customer.name,
          phone: row.phone,
          phones: row.customer.phones.map((item) => item.phone),
          initials: initialsOf(row.customer.name, row.phone),
          addressLabel:
            address?.label ?? address?.areaLabel ?? null,
          addressLine: address?.addressLine ?? null,
        };
      });
    },

    async get(actor: AuthUser, id: string): Promise<CustomerDetail> {
      requireRead(actor);
      return detailOf(id);
    },

    async create(
      actor: AuthUser,
      input: {
        name?: string | null;
        phone: string;
        notes?: string | null;
        address?: {
          label?: string | null;
          areaLabel?: string | null;
          addressLine?: string | null;
          latitude?: number | null;
          longitude?: number | null;
        } | null;
      },
    ): Promise<CustomerDetail> {
      requireManage(actor);
      const phone = normalizePhone(input.phone);
      if (!phone) {
        throw new CustomerError("invalid_input", "رقم الهاتف غير صالح");
      }
      const existing = await prisma.customerPhone.findUnique({
        where: { phone },
      });
      if (existing) {
        throw new CustomerError("conflict", "يوجد زبون بهذا الرقم");
      }
      const created = await prisma.$transaction(async (tx) => {
        const customer = await tx.customer.create({
          data: {
            name: blank(input.name),
            notes: blank(input.notes),
            createdById: actor.id,
            phones: { create: { phone, isPrimary: true } },
          },
        });
        const address = input.address;
        if (
          address &&
          (blank(address.addressLine) ||
            blank(address.areaLabel) ||
            blank(address.label))
        ) {
          await tx.customerAddress.create({
            data: {
              customerId: customer.id,
              label: blank(address.label),
              areaLabel: blank(address.areaLabel),
              addressLine: blank(address.addressLine),
              latitude:
                address.latitude === null || address.latitude === undefined
                  ? null
                  : address.latitude.toFixed(6),
              longitude:
                address.longitude === null || address.longitude === undefined
                  ? null
                  : address.longitude.toFixed(6),
              isDefault: true,
            },
          });
        }
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "customer.create",
            entityType: "customer",
            entityId: customer.id,
            metadata: { phone },
          },
        });
        return customer.id;
      });
      return detailOf(created);
    },

    async update(
      actor: AuthUser,
      id: string,
      input: {
        name?: string | null;
        notes?: string | null;
      },
    ): Promise<CustomerDetail> {
      requireManage(actor);
      const current = await prisma.customer.findUnique({ where: { id } });
      if (!current) {
        throw new CustomerError("not_found", "الزبون غير موجود");
      }
      await prisma.customer.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: blank(input.name) } : {}),
          ...(input.notes !== undefined ? { notes: blank(input.notes) } : {}),
        },
      });
      await prisma.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "customer.update",
          entityType: "customer",
          entityId: id,
          metadata: {},
        },
      });
      return detailOf(id);
    },

    async remove(actor: AuthUser, id: string): Promise<void> {
      requireManage(actor);
      const current = await prisma.customer.findUnique({
        where: { id },
        include: {
          phones: { select: { phone: true }, take: 1 },
          _count: { select: { orders: true } },
        },
      });
      if (!current) {
        throw new CustomerError("not_found", "الزبون غير موجود");
      }
      if (current._count.orders > 0) {
        throw new CustomerError(
          "in_use",
          "لا يمكن حذف زبون مرتبط بطلبات — احذف العناوين فقط أو عدّل البيانات",
        );
      }
      await prisma.customer.delete({ where: { id } });
      await prisma.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "customer.delete",
          entityType: "customer",
          entityId: id,
          metadata: { phone: current.phones[0]?.phone ?? null },
        },
      });
    },

    async addPhone(
      actor: AuthUser,
      customerId: string,
      input: { phone: string; label?: string | null; isPrimary?: boolean },
    ): Promise<CustomerDetail> {
      requireManage(actor);
      const phone = normalizePhone(input.phone);
      if (!phone) {
        throw new CustomerError("invalid_input", "رقم الهاتف غير صالح");
      }
      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
      });
      if (!customer) {
        throw new CustomerError("not_found", "الزبون غير موجود");
      }
      const clash = await prisma.customerPhone.findUnique({ where: { phone } });
      if (clash) {
        throw new CustomerError(
          "conflict",
          clash.customerId === customerId
            ? "الرقم مسجّل مسبقًا لهذا الزبون"
            : "هذا الرقم مسجّل لزبون آخر",
        );
      }
      await prisma.$transaction(async (tx) => {
        const count = await tx.customerPhone.count({ where: { customerId } });
        const makePrimary = input.isPrimary === true || count === 0;
        if (makePrimary) {
          await tx.customerPhone.updateMany({
            where: { customerId, isPrimary: true },
            data: { isPrimary: false },
          });
        }
        await tx.customerPhone.create({
          data: {
            customerId,
            phone,
            label: blank(input.label),
            isPrimary: makePrimary,
          },
        });
      });
      return detailOf(customerId);
    },

    async updatePhone(
      actor: AuthUser,
      customerId: string,
      phoneId: string,
      input: {
        phone?: string;
        label?: string | null;
        isPrimary?: boolean;
      },
    ): Promise<CustomerDetail> {
      requireManage(actor);
      const row = await prisma.customerPhone.findFirst({
        where: { id: phoneId, customerId },
      });
      if (!row) {
        throw new CustomerError("not_found", "رقم الهاتف غير موجود");
      }
      let nextPhone = row.phone;
      if (input.phone !== undefined) {
        const normalized = normalizePhone(input.phone);
        if (!normalized) {
          throw new CustomerError("invalid_input", "رقم الهاتف غير صالح");
        }
        if (normalized !== row.phone) {
          const clash = await prisma.customerPhone.findUnique({
            where: { phone: normalized },
          });
          if (clash) {
            throw new CustomerError("conflict", "هذا الرقم مسجّل لزبون آخر");
          }
          nextPhone = normalized;
        }
      }
      await prisma.$transaction(async (tx) => {
        if (input.isPrimary === true) {
          await tx.customerPhone.updateMany({
            where: { customerId, isPrimary: true },
            data: { isPrimary: false },
          });
        }
        await tx.customerPhone.update({
          where: { id: phoneId },
          data: {
            phone: nextPhone,
            ...(input.label !== undefined
              ? { label: blank(input.label) }
              : {}),
            ...(input.isPrimary !== undefined
              ? { isPrimary: input.isPrimary }
              : {}),
          },
        });
      });
      return detailOf(customerId);
    },

    async removePhone(
      actor: AuthUser,
      customerId: string,
      phoneId: string,
    ): Promise<CustomerDetail> {
      requireManage(actor);
      const row = await prisma.customerPhone.findFirst({
        where: { id: phoneId, customerId },
      });
      if (!row) {
        throw new CustomerError("not_found", "رقم الهاتف غير موجود");
      }
      const count = await prisma.customerPhone.count({ where: { customerId } });
      if (count <= 1) {
        throw new CustomerError(
          "invalid_input",
          "يجب أن يبقى للزبون رقم هاتف واحد على الأقل",
        );
      }
      await prisma.$transaction(async (tx) => {
        await tx.customerPhone.delete({ where: { id: phoneId } });
        if (row.isPrimary) {
          const next = await tx.customerPhone.findFirst({
            where: { customerId },
            orderBy: { createdAt: "asc" },
          });
          if (next) {
            await tx.customerPhone.update({
              where: { id: next.id },
              data: { isPrimary: true },
            });
          }
        }
      });
      return detailOf(customerId);
    },

    async addAddress(
      actor: AuthUser,
      customerId: string,
      input: {
        label?: string | null;
        areaLabel?: string | null;
        addressLine?: string | null;
        latitude?: number | null;
        longitude?: number | null;
        isDefault?: boolean;
      },
    ): Promise<CustomerDetail> {
      requireManage(actor);
      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
      });
      if (!customer) {
        throw new CustomerError("not_found", "الزبون غير موجود");
      }
      if (
        !blank(input.label) &&
        !blank(input.areaLabel) &&
        !blank(input.addressLine)
      ) {
        throw new CustomerError("invalid_input", "أدخل تفاصيل العنوان");
      }
      await prisma.$transaction(async (tx) => {
        const count = await tx.customerAddress.count({
          where: { customerId },
        });
        const makeDefault = input.isDefault === true || count === 0;
        if (makeDefault) {
          await tx.customerAddress.updateMany({
            where: { customerId, isDefault: true },
            data: { isDefault: false },
          });
        }
        await tx.customerAddress.create({
          data: {
            customerId,
            label: blank(input.label),
            areaLabel: blank(input.areaLabel),
            addressLine: blank(input.addressLine),
            latitude:
              input.latitude === null || input.latitude === undefined
                ? null
                : input.latitude.toFixed(6),
            longitude:
              input.longitude === null || input.longitude === undefined
                ? null
                : input.longitude.toFixed(6),
            isDefault: makeDefault,
          },
        });
      });
      return detailOf(customerId);
    },

    async updateAddress(
      actor: AuthUser,
      customerId: string,
      addressId: string,
      input: {
        label?: string | null;
        areaLabel?: string | null;
        addressLine?: string | null;
        latitude?: number | null;
        longitude?: number | null;
        isDefault?: boolean;
      },
    ): Promise<CustomerDetail> {
      requireManage(actor);
      const address = await prisma.customerAddress.findFirst({
        where: { id: addressId, customerId },
      });
      if (!address) {
        throw new CustomerError("not_found", "العنوان غير موجود");
      }
      await prisma.$transaction(async (tx) => {
        if (input.isDefault === true) {
          await tx.customerAddress.updateMany({
            where: { customerId, isDefault: true },
            data: { isDefault: false },
          });
        }
        const updated = await tx.customerAddress.update({
          where: { id: addressId },
          data: {
            ...(input.label !== undefined
              ? { label: blank(input.label) }
              : {}),
            ...(input.areaLabel !== undefined
              ? { areaLabel: blank(input.areaLabel) }
              : {}),
            ...(input.addressLine !== undefined
              ? { addressLine: blank(input.addressLine) }
              : {}),
            ...(input.latitude !== undefined
              ? {
                  latitude:
                    input.latitude === null
                      ? null
                      : input.latitude.toFixed(6),
                }
              : {}),
            ...(input.longitude !== undefined
              ? {
                  longitude:
                    input.longitude === null
                      ? null
                      : input.longitude.toFixed(6),
                }
              : {}),
            ...(input.isDefault !== undefined
              ? { isDefault: input.isDefault }
              : {}),
          },
        });
        const syncLocation =
          input.latitude !== undefined || input.longitude !== undefined;
        const syncLine = input.addressLine !== undefined;
        if (syncLocation || syncLine) {
          await tx.order.updateMany({
            where: {
              customerAddressId: addressId,
              status: {
                in: [
                  "AVAILABLE",
                  "ASSIGNED",
                  "PICKING_UP",
                  "PICKED_UP",
                  "ON_THE_WAY",
                ],
              },
            },
            data: {
              ...(syncLine ? { addressLine: updated.addressLine } : {}),
              ...(syncLocation
                ? {
                    customerLatitude: updated.latitude,
                    customerLongitude: updated.longitude,
                  }
                : {}),
            },
          });
        }
      });
      return detailOf(customerId);
    },

    async removeAddress(
      actor: AuthUser,
      customerId: string,
      addressId: string,
    ): Promise<CustomerDetail> {
      requireManage(actor);
      const address = await prisma.customerAddress.findFirst({
        where: { id: addressId, customerId },
        include: { _count: { select: { orders: true } } },
      });
      if (!address) {
        throw new CustomerError("not_found", "العنوان غير موجود");
      }
      if (address._count.orders > 0) {
        throw new CustomerError(
          "in_use",
          "لا يمكن حذف عنوان مرتبط بطلبات",
        );
      }
      await prisma.$transaction(async (tx) => {
        await tx.customerAddress.delete({ where: { id: addressId } });
        if (address.isDefault) {
          const next = await tx.customerAddress.findFirst({
            where: { customerId },
            orderBy: { createdAt: "asc" },
          });
          if (next) {
            await tx.customerAddress.update({
              where: { id: next.id },
              data: { isDefault: true },
            });
          }
        }
      });
      return detailOf(customerId);
    },
  };
}
