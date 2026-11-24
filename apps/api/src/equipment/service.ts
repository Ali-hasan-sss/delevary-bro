import {
  EQUIPMENT_CONDITIONS,
  type AuthUser,
  type EquipmentCondition,
  type EquipmentHeldView,
  type EquipmentItemView,
  type EquipmentTypeView,
  type PageMeta,
  pageWindow,
} from "@delivery/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";

type Store = PrismaClient | Prisma.TransactionClient;

export class EquipmentError extends Error {
  readonly code:
    | "not_found"
    | "forbidden"
    | "already_held"
    | "not_held"
    | "retired"
    | "invalid_state";

  constructor(code: EquipmentError["code"], message: string) {
    super(message);
    this.name = "EquipmentError";
    this.code = code;
  }
}

export function equipmentStatus(code: EquipmentError["code"]): number {
  if (code === "not_found") {
    return 404;
  }
  if (code === "forbidden") {
    return 403;
  }
  if (code === "already_held" || code === "not_held" || code === "retired") {
    return 409;
  }
  return 400;
}

const conditionSet = new Set<string>(EQUIPMENT_CONDITIONS);

function asCondition(value: string): EquipmentCondition {
  if (!conditionSet.has(value)) {
    throw new EquipmentError("invalid_state", "حالة المعدة غير صالحة");
  }
  return value as EquipmentCondition;
}

function heldView(row: {
  id: string;
  itemId: string;
  assignedAt: Date;
  notes: string | null;
  item: {
    assetCode: string;
    condition: string;
    notes: string | null;
    type: { code: string; name: string };
  };
}): EquipmentHeldView {
  const label =
    row.item.notes?.trim() ||
    row.notes?.trim() ||
    row.item.type.name;
  return {
    assignmentId: row.id,
    itemId: row.itemId,
    assetCode: row.item.assetCode,
    typeCode: row.item.type.code,
    typeName: row.item.type.name,
    label,
    condition: asCondition(row.item.condition),
    assignedAt: row.assignedAt.toISOString(),
    notes: row.notes ?? row.item.notes,
  };
}

export type EquipmentService = ReturnType<typeof createEquipmentService>;

export function createEquipmentService(deps: { prisma: PrismaClient }) {
  const { prisma } = deps;

  async function listHeldByUser(
    store: Store,
    userId: string,
  ): Promise<EquipmentHeldView[]> {
    const rows = await store.equipmentAssignment.findMany({
      where: { holderUserId: userId, returnedAt: null },
      include: {
        item: { include: { type: true } },
      },
      orderBy: [{ assignedAt: "desc" }, { id: "asc" }],
    });
    return rows.map(heldView);
  }

  return {
    listHeldByUser(userId: string) {
      return listHeldByUser(prisma, userId);
    },

    async listTypes(): Promise<EquipmentTypeView[]> {
      const rows = await prisma.equipmentType.findMany({
        orderBy: [{ name: "asc" }, { code: "asc" }],
      });
      return rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        isActive: row.isActive,
      }));
    },

    async createType(
      actor: AuthUser,
      input: { code: string; name: string },
    ): Promise<EquipmentTypeView> {
      if (!actor.permissions.includes("equipment.manage")) {
        throw new EquipmentError("forbidden", "ليست لديك صلاحية إدارة المعدات");
      }
      const code = input.code.trim().toUpperCase();
      const name = input.name.trim();
      if (!/^[A-Z][A-Z0-9_]{1,30}$/.test(code)) {
        throw new EquipmentError("invalid_state", "رمز النوع غير صالح");
      }
      if (name.length < 2 || name.length > 80) {
        throw new EquipmentError("invalid_state", "اسم النوع غير صالح");
      }
      try {
        const row = await prisma.equipmentType.create({
          data: { code, name },
        });
        await prisma.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "equipment.type.create",
            entityType: "equipment_type",
            entityId: row.id,
            metadata: { code, name },
          },
        });
        return {
          id: row.id,
          code: row.code,
          name: row.name,
          isActive: row.isActive,
        };
      } catch {
        throw new EquipmentError("invalid_state", "رمز النوع مستخدم");
      }
    },

    async listItems(query: {
      page: number;
      pageSize: number;
      q: string;
      availableOnly?: boolean;
    }): Promise<{ items: EquipmentItemView[]; page: PageMeta }> {
      const term = query.q.trim();
      const where: Prisma.EquipmentItemWhereInput = {
        ...(query.availableOnly
          ? {
              retiredAt: null,
              assignments: { none: { returnedAt: null } },
            }
          : {}),
        ...(term
          ? {
              OR: [
                { assetCode: { contains: term, mode: "insensitive" } },
                {
                  type: {
                    OR: [
                      { name: { contains: term, mode: "insensitive" } },
                      { code: { contains: term, mode: "insensitive" } },
                    ],
                  },
                },
              ],
            }
          : {}),
      };
      const total = await prisma.equipmentItem.count({ where });
      const window = pageWindow(total, query.page, query.pageSize);
      const rows = await prisma.equipmentItem.findMany({
        where,
        include: {
          type: true,
          assignments: {
            where: { returnedAt: null },
            take: 1,
            include: {
              holder: { select: { id: true, displayName: true } },
            },
          },
        },
        orderBy: [{ assetCode: "asc" }, { id: "asc" }],
        skip: window.skip,
        take: query.pageSize,
      });
      return {
        items: rows.map((row) => {
          const open = row.assignments[0];
          return {
            id: row.id,
            typeId: row.typeId,
            typeCode: row.type.code,
            typeName: row.type.name,
            assetCode: row.assetCode,
            condition: asCondition(row.condition),
            notes: row.notes,
            retiredAt: row.retiredAt?.toISOString() ?? null,
            heldByUserId: open?.holder.id ?? null,
            heldByName: open?.holder.displayName ?? null,
          };
        }),
        page: window.meta,
      };
    },

    async createItem(
      actor: AuthUser,
      input: { typeId: string; assetCode: string; notes?: string | null },
    ): Promise<EquipmentItemView> {
      if (!actor.permissions.includes("equipment.manage")) {
        throw new EquipmentError("forbidden", "ليست لديك صلاحية إدارة المعدات");
      }
      const type = await prisma.equipmentType.findUnique({
        where: { id: input.typeId },
      });
      if (!type || !type.isActive) {
        throw new EquipmentError("not_found", "نوع المعدة غير موجود");
      }
      const assetCode = input.assetCode.trim().toUpperCase();
      if (assetCode.length < 2 || assetCode.length > 64) {
        throw new EquipmentError("invalid_state", "رمز القطعة غير صالح");
      }
      try {
        const row = await prisma.equipmentItem.create({
          data: {
            typeId: type.id,
            assetCode,
            notes: input.notes?.trim() ? input.notes.trim() : null,
          },
          include: { type: true },
        });
        await prisma.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "equipment.item.create",
            entityType: "equipment_item",
            entityId: row.id,
            metadata: { assetCode, typeId: type.id },
          },
        });
        return {
          id: row.id,
          typeId: row.typeId,
          typeCode: row.type.code,
          typeName: row.type.name,
          assetCode: row.assetCode,
          condition: asCondition(row.condition),
          notes: row.notes,
          retiredAt: null,
          heldByUserId: null,
          heldByName: null,
        };
      } catch {
        throw new EquipmentError("invalid_state", "رمز القطعة مستخدم");
      }
    },

    async assign(
      actor: AuthUser,
      input: { itemId: string; holderUserId: string; notes?: string | null },
    ): Promise<EquipmentHeldView> {
      if (!actor.permissions.includes("equipment.assign")) {
        throw new EquipmentError("forbidden", "ليست لديك صلاحية إسناد المعدات");
      }
      return prisma.$transaction(async (tx) => {
        const item = await tx.equipmentItem.findUnique({
          where: { id: input.itemId },
          include: {
            type: true,
            assignments: { where: { returnedAt: null }, take: 1 },
          },
        });
        if (!item) {
          throw new EquipmentError("not_found", "القطعة غير موجودة");
        }
        if (item.retiredAt) {
          throw new EquipmentError("retired", "القطعة متقاعدة");
        }
        if (item.assignments.length > 0) {
          throw new EquipmentError("already_held", "القطعة مسندة حاليًا");
        }
        const holder = await tx.user.findUnique({
          where: { id: input.holderUserId },
          include: { captainProfile: { select: { id: true } } },
        });
        if (!holder || holder.status === "DEACTIVATED") {
          throw new EquipmentError("not_found", "المستلم غير موجود أو معطّل");
        }
        const assignment = await tx.equipmentAssignment.create({
          data: {
            itemId: item.id,
            holderUserId: holder.id,
            captainId: holder.captainProfile?.id ?? null,
            assignedById: actor.id,
            notes: input.notes?.trim() ? input.notes.trim() : null,
          },
          include: { item: { include: { type: true } } },
        });
        await tx.equipmentEvent.create({
          data: {
            itemId: item.id,
            assignmentId: assignment.id,
            kind: "ASSIGNED",
            toCondition: item.condition,
            note: assignment.notes,
            actorId: actor.id,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "equipment.assign",
            entityType: "equipment_assignment",
            entityId: assignment.id,
            metadata: {
              itemId: item.id,
              holderUserId: holder.id,
              assetCode: item.assetCode,
            },
          },
        });
        return heldView(assignment);
      });
    },

    /** Create a labeled equipment piece from free text and assign it to a holder. */
    async issueByLabel(
      actor: AuthUser,
      input: {
        holderUserId: string;
        label: string;
        notes?: string | null;
      },
    ): Promise<EquipmentHeldView> {
      if (!actor.permissions.includes("equipment.assign")) {
        throw new EquipmentError("forbidden", "ليست لديك صلاحية إسناد المعدات");
      }
      const label = input.label.trim().replace(/\s+/g, " ");
      if (label.length < 1 || label.length > 80) {
        throw new EquipmentError(
          "invalid_state",
          "اكتب وصف العتاد بين حرف و80 حرفًا",
        );
      }
      return prisma.$transaction(async (tx) => {
        const holder = await tx.user.findUnique({
          where: { id: input.holderUserId },
          include: { captainProfile: { select: { id: true } } },
        });
        if (!holder || holder.status === "DEACTIVATED") {
          throw new EquipmentError("not_found", "المستلم غير موجود أو معطّل");
        }
        let type = await tx.equipmentType.findUnique({
          where: { code: "LABEL" },
        });
        if (!type) {
          type = await tx.equipmentType.create({
            data: { code: "LABEL", name: "عهدة عينية", isActive: true },
          });
        }
        const assetCode = `L-${Date.now().toString(36).toUpperCase()}-${Math.floor(
          Math.random() * 1_000_000,
        )
          .toString(36)
          .toUpperCase()}`;
        const item = await tx.equipmentItem.create({
          data: {
            typeId: type.id,
            assetCode,
            notes: label,
          },
        });
        const assignment = await tx.equipmentAssignment.create({
          data: {
            itemId: item.id,
            holderUserId: holder.id,
            captainId: holder.captainProfile?.id ?? null,
            assignedById: actor.id,
            notes: input.notes?.trim() ? input.notes.trim() : null,
          },
          include: { item: { include: { type: true } } },
        });
        await tx.equipmentEvent.create({
          data: {
            itemId: item.id,
            assignmentId: assignment.id,
            kind: "ASSIGNED",
            toCondition: item.condition,
            note: label,
            actorId: actor.id,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "equipment.issue_label",
            entityType: "equipment_assignment",
            entityId: assignment.id,
            metadata: {
              itemId: item.id,
              holderUserId: holder.id,
              label,
            },
          },
        });
        return heldView(assignment);
      });
    },

    async returnItem(
      actor: AuthUser,
      input: {
        assignmentId: string;
        condition: EquipmentCondition;
        notes?: string | null;
      },
    ): Promise<EquipmentHeldView> {
      if (!actor.permissions.includes("equipment.return")) {
        throw new EquipmentError("forbidden", "ليست لديك صلاحية إرجاع المعدات");
      }
      const condition = asCondition(input.condition);
      return prisma.$transaction(async (tx) => {
        const open = await tx.equipmentAssignment.findUnique({
          where: { id: input.assignmentId },
          include: { item: { include: { type: true } } },
        });
        if (!open || open.returnedAt) {
          throw new EquipmentError("not_held", "لا يوجد إسناد مفتوح");
        }
        const updated = await tx.equipmentAssignment.update({
          where: { id: open.id },
          data: {
            returnedAt: new Date(),
            returnedById: actor.id,
            returnCondition: condition,
            notes: input.notes?.trim()
              ? input.notes.trim()
              : open.notes,
          },
          include: { item: { include: { type: true } } },
        });
        await tx.equipmentItem.update({
          where: { id: open.itemId },
          data: { condition },
        });
        await tx.equipmentEvent.create({
          data: {
            itemId: open.itemId,
            assignmentId: open.id,
            kind: "RETURNED",
            fromCondition: open.item.condition,
            toCondition: condition,
            note: input.notes?.trim() ? input.notes.trim() : null,
            actorId: actor.id,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "equipment.return",
            entityType: "equipment_assignment",
            entityId: open.id,
            metadata: {
              itemId: open.itemId,
              condition,
              holderUserId: open.holderUserId,
            },
          },
        });
        return heldView({
          ...updated,
          item: { ...updated.item, condition },
        });
      });
    },

    async assertClearForOffboarding(
      store: Store,
      userId: string,
    ): Promise<void> {
      const open = await store.equipmentAssignment.count({
        where: { holderUserId: userId, returnedAt: null },
      });
      if (open > 0) {
        throw new EquipmentError(
          "already_held",
          "يجب إرجاع معدات الشركة قبل تعطيل الحساب",
        );
      }
    },
  };
}
