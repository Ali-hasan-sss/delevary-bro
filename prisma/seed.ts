import {
  BASE_COMMISSION_RULE,
  BUSINESS_DAY,
  CHART_OF_ACCOUNTS,
  COMPANY_SETTINGS_ID,
  CURRENCY,
  PERMISSIONS,
  ROLE_GRANTS,
  ROLE_KEYS,
  ROLE_NAMES,
  STARTER_EQUIPMENT_TYPES,
  SYSTEM_USER_ID,
  type RoleKey,
} from "@delivery/shared";
import { PrismaClient } from "../apps/api/src/generated/prisma/index.js";

const DEV_PASSWORD = "DevOnly-ChangeMe-1";

const prisma = new PrismaClient();

async function seedAccess(): Promise<Map<RoleKey, string>> {
  const permissionIds = new Map<string, string>();
  for (const permission of PERMISSIONS) {
    const row = await prisma.permission.upsert({
      where: { key: permission.key },
      create: {
        key: permission.key,
        description: permission.description,
      },
      update: { description: permission.description },
    });
    permissionIds.set(permission.key, row.id);
  }

  const roleIds = new Map<RoleKey, string>();
  for (const key of ROLE_KEYS) {
    const role = await prisma.role.upsert({
      where: { key },
      create: { key, name: ROLE_NAMES[key] },
      update: { name: ROLE_NAMES[key] },
    });
    roleIds.set(key, role.id);
    for (const permissionKey of ROLE_GRANTS[key]) {
      const permissionId = permissionIds.get(permissionKey);
      if (!permissionId) {
        throw new Error(`missing permission ${permissionKey}`);
      }
      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: { roleId: role.id, permissionId },
        },
        create: { roleId: role.id, permissionId },
        update: {},
      });
    }
    await prisma.rolePermission.deleteMany({
      where: {
        roleId: role.id,
        permission: { key: { notIn: [...ROLE_GRANTS[key]] } },
      },
    });
  }
  return roleIds;
}

async function seedReferenceData(): Promise<void> {
  await prisma.user.upsert({
    where: { id: SYSTEM_USER_ID },
    create: {
      id: SYSTEM_USER_ID,
      username: "system",
      displayName: "System",
      passwordHash: "!disabled",
      status: "DEACTIVATED",
    },
    update: { status: "DEACTIVATED" },
  });

  for (const account of CHART_OF_ACCOUNTS) {
    await prisma.account.upsert({
      where: { code: account.code },
      create: {
        code: account.code,
        name: account.name,
        accountType: account.accountType,
        normalBalance: account.normalBalance,
      },
      update: {
        name: account.name,
        accountType: account.accountType,
        normalBalance: account.normalBalance,
      },
    });
  }

  await prisma.companySettings.upsert({
    where: { id: COMPANY_SETTINGS_ID },
    create: {
      id: COMPANY_SETTINGS_ID,
      timezone: BUSINESS_DAY.timeZone,
      businessDayStartMinute: BUSINESS_DAY.startHour * 60,
      currencyCode: CURRENCY.code,
      currencyScale: CURRENCY.scale,
      commissionRate: BASE_COMMISSION_RULE.rate,
      orderBaseFee: "5000",
      stopFee: "1000",
      waitBlockFee: "10",
      updatedById: SYSTEM_USER_ID,
    },
    update: {},
  });

  for (const equipmentType of STARTER_EQUIPMENT_TYPES) {
    await prisma.equipmentType.upsert({
      where: { code: equipmentType.code },
      create: equipmentType,
      update: { name: equipmentType.name },
    });
  }

  await prisma.commissionRule.upsert({
    where: { id: BASE_COMMISSION_RULE.id },
    create: {
      id: BASE_COMMISSION_RULE.id,
      scope: "COMPANY",
      rate: BASE_COMMISSION_RULE.rate,
      priority: BASE_COMMISSION_RULE.priority,
      effectiveFrom: new Date(
        `${BASE_COMMISSION_RULE.effectiveFrom}T00:00:00.000Z`,
      ),
      createdById: SYSTEM_USER_ID,
      note: "Initial company commission rule.",
    },
    update: {},
  });
}

async function seedDevelopmentStaff(
  roleIds: Map<RoleKey, string>,
): Promise<void> {
  const { hash } = await import("@node-rs/argon2");
  // Library default is Argon2id, 19 MiB, two passes, one thread.
  const passwordHash = await hash(DEV_PASSWORD);
  const staff = [
    { username: "dev.admin", displayName: "Dev Admin", role: "ADMIN", phone: "0991000001" },
    {
      username: "dev.controller",
      displayName: "Dev Controller",
      role: "CONTROLLER",
      phone: "0991000002",
    },
    {
      username: "dev.captain",
      displayName: "Dev Captain",
      role: "CAPTAIN",
      phone: "0991000003",
    },
  ] as const;

  for (const member of staff) {
    const user = await prisma.user.upsert({
      where: { username: member.username },
      create: {
        username: member.username,
        displayName: member.displayName,
        passwordHash,
        phone: member.phone,
        status: "ACTIVE",
        createdById: SYSTEM_USER_ID,
      },
      update: {},
    });
    if (!user.phone) {
      await prisma.user.update({
        where: { id: user.id },
        data: { phone: member.phone },
      });
    }
    const roleId = roleIds.get(member.role);
    if (!roleId) {
      throw new Error(`missing role ${member.role}`);
    }
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId } },
      create: { userId: user.id, roleId },
      update: {},
    });
    if (member.role === "CAPTAIN") {
      await prisma.captainProfile.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          maxActiveOrders: 3,
          availability: "AVAILABLE",
        },
        update: {},
      });
    }
  }

  const bag = await prisma.equipmentType.findUniqueOrThrow({
    where: { code: "BAG" },
  });
  await prisma.equipmentItem.upsert({
    where: { assetCode: "DEV-BAG-001" },
    create: {
      typeId: bag.id,
      assetCode: "DEV-BAG-001",
      notes: "Development sample only.",
    },
    update: {},
  });
}

async function main(): Promise<void> {
  const roleIds = await seedAccess();
  await seedReferenceData();
  if (process.env.NODE_ENV === "development") {
    await seedDevelopmentStaff(roleIds);
  }
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
