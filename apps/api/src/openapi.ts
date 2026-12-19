import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import swaggerJsdoc from "swagger-jsdoc";

const definition = {
  openapi: "3.0.3",
  info: {
    title: "DELIVERY BRO API",
    version: "0.1.0",
    description:
      "واجهة التشغيل الداخلية. الحسابات ينشئها المدير، ولا يوجد تسجيل عام. هذه الوثيقة تُولَّد من تعليقات @openapi بجانب كل مسار.",
  },
  servers: [{ url: "/" }],
  tags: [
    { name: "الصحة", description: "فحص جاهزية الخدمة" },
    { name: "الدخول", description: "الجلسة والرموز والصلاحيات" },
    { name: "الموظفون", description: "حسابات ينشئها المدير فقط" },
    { name: "الكباتن", description: "الملف والتوفر والحد والإيقاف" },
    { name: "الإعدادات", description: "نسبة عمولة الشركة" },
    { name: "الطلبات", description: "إنشاء الطلبات والطابور والإسناد" },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "رمز الوصول القصير. لا يُرسل رمز التحديث في هذه الترويسة.",
      },
    },
    schemas: {
      Page: {
        type: "object",
        required: ["page", "pageSize", "total", "pageCount"],
        properties: {
          page: { type: "integer", minimum: 1 },
          pageSize: { type: "integer", minimum: 1, maximum: 100 },
          total: { type: "integer", minimum: 0 },
          pageCount: { type: "integer", minimum: 1 },
        },
      },
      ErrorBody: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              requestId: { type: "string" },
            },
          },
        },
      },
      AuthUser: {
        type: "object",
        required: ["id", "username", "displayName", "roles", "permissions"],
        properties: {
          id: { type: "string", format: "uuid" },
          username: { type: "string" },
          displayName: { type: "string" },
          roles: {
            type: "array",
            items: { type: "string", enum: ["ADMIN", "CONTROLLER", "CAPTAIN"] },
          },
          permissions: { type: "array", items: { type: "string" } },
        },
      },
      AuthTokens: {
        type: "object",
        required: [
          "accessToken",
          "refreshToken",
          "accessExpiresAt",
          "refreshExpiresAt",
          "deviceId",
        ],
        properties: {
          accessToken: { type: "string" },
          refreshToken: { type: "string" },
          accessExpiresAt: { type: "string", format: "date-time" },
          refreshExpiresAt: { type: "string", format: "date-time" },
          deviceId: { type: "string", format: "uuid" },
        },
      },
      AuthSuccess: {
        type: "object",
        required: ["user", "tokens"],
        properties: {
          user: { $ref: "#/components/schemas/AuthUser" },
          tokens: { $ref: "#/components/schemas/AuthTokens" },
        },
      },
      StaffAccount: {
        type: "object",
        required: ["id", "username", "displayName", "status", "roles", "pushReady"],
        properties: {
          id: { type: "string", format: "uuid" },
          username: { type: "string" },
          displayName: { type: "string" },
          phone: { type: "string", nullable: true },
          status: {
            type: "string",
            enum: ["ACTIVE", "SUSPENDED", "DEACTIVATED"],
          },
          roles: {
            type: "array",
            items: { type: "string", enum: ["ADMIN", "CONTROLLER", "CAPTAIN"] },
          },
          pushReady: { type: "boolean" },
        },
      },
      CaptainProfile: {
        type: "object",
        required: [
          "id",
          "userId",
          "displayName",
          "status",
          "availability",
          "maxActiveOrders",
          "activeOrderCount",
          "claimBlock",
          "notes",
        ],
        properties: {
          id: { type: "string", format: "uuid" },
          userId: { type: "string", format: "uuid" },
          displayName: { type: "string" },
          phone: { type: "string", nullable: true },
          status: {
            type: "string",
            enum: ["ACTIVE", "SUSPENDED", "DEACTIVATED"],
          },
          availability: { type: "string", enum: ["AVAILABLE", "UNAVAILABLE"] },
          maxActiveOrders: { type: "integer" },
          activeOrderCount: { type: "integer" },
          claimBlock: {
            type: "string",
            nullable: true,
            enum: ["deactivated", "suspended", "unavailable", "at_capacity"],
          },
          notes: { type: "string", nullable: true },
        },
      },
      CommissionRule: {
        type: "object",
        required: [
          "id",
          "scope",
          "rate",
          "priority",
          "effectiveFrom",
          "effectiveTo",
          "createdAt",
          "note",
        ],
        properties: {
          id: { type: "string", format: "uuid" },
          scope: { type: "string", enum: ["COMPANY", "CAPTAIN"] },
          captainId: { type: "string", format: "uuid", nullable: true },
          captainName: { type: "string", nullable: true },
          rate: { type: "string" },
          priority: { type: "integer" },
          effectiveFrom: { type: "string", format: "date" },
          effectiveTo: { type: "string", format: "date", nullable: true },
          createdAt: { type: "string", format: "date-time" },
          note: { type: "string", nullable: true },
        },
      },
      CompanySettings: {
        type: "object",
        required: ["commissionPercent", "orderBaseFee", "stopFee", "waitBlockFee"],
        properties: {
          commissionPercent: { type: "string", example: "20" },
          orderBaseFee: { type: "string", example: "5000" },
          stopFee: { type: "string", example: "1000" },
          waitBlockFee: { type: "string", example: "10" },
        },
      },
      OrderPreview: {
        type: "object",
        required: [
          "orderId",
          "code",
          "areaLabel",
          "purchaseSummary",
          "itemCount",
          "deliveryFee",
          "currencyCode",
          "availableAt",
        ],
        properties: {
          orderId: { type: "string", format: "uuid" },
          code: { type: "string" },
          areaLabel: { type: "string", nullable: true },
          purchaseSummary: { type: "string" },
          itemCount: { type: "integer" },
          deliveryFee: { type: "string", nullable: true },
          currencyCode: { type: "string", example: "SYP" },
          availableAt: { type: "string", format: "date-time" },
        },
      },
      OrderStatusCounts: {
        type: "object",
        required: [
          "DRAFT",
          "AVAILABLE",
          "ASSIGNED",
          "PICKING_UP",
          "PICKED_UP",
          "ON_THE_WAY",
          "DELIVERED",
          "COMPLETED",
          "CANCELLED",
        ],
        properties: {
          DRAFT: { type: "integer", minimum: 0 },
          AVAILABLE: { type: "integer", minimum: 0 },
          ASSIGNED: { type: "integer", minimum: 0 },
          PICKING_UP: { type: "integer", minimum: 0 },
          PICKED_UP: { type: "integer", minimum: 0 },
          ON_THE_WAY: { type: "integer", minimum: 0 },
          DELIVERED: { type: "integer", minimum: 0 },
          COMPLETED: { type: "integer", minimum: 0 },
          CANCELLED: { type: "integer", minimum: 0 },
        },
      },
      OrderListItem: {
        type: "object",
        required: [
          "id",
          "code",
          "status",
          "kind",
          "stopCount",
          "customerName",
          "customerPhone",
          "purchaseSummary",
          "deliveryFee",
          "customerTotal",
          "currencyCode",
          "createdAt",
        ],
        properties: {
          id: { type: "string", format: "uuid" },
          code: { type: "string" },
          status: { type: "string" },
          kind: { type: "string", enum: ["INTERNAL", "EXTERNAL"] },
          stopCount: { type: "integer" },
          externalBaseFee: { type: "string", nullable: true },
          customerName: { type: "string", nullable: true },
          customerPhone: { type: "string" },
          areaLabel: { type: "string", nullable: true },
          purchaseSummary: { type: "string" },
          items: {
            type: "array",
            items: {
              type: "object",
              required: ["id", "description", "quantity", "lineAmount"],
              properties: {
                id: { type: "string", format: "uuid" },
                description: { type: "string" },
                quantity: { type: "integer" },
                lineAmount: { type: "string" },
              },
            },
          },
          deliveryFee: { type: "string", nullable: true },
          customerTotal: { type: "string", nullable: true },
          currencyCode: { type: "string" },
          assignedCaptainName: { type: "string", nullable: true },
          createdAt: { type: "string", format: "date-time" },
          invoiceSent: { type: "boolean" },
          invoiceSentAt: { type: "string", format: "date-time", nullable: true },
        },
      },
      OrderDetail: {
        type: "object",
        required: [
          "id",
          "code",
          "status",
          "kind",
          "stopCount",
          "customerPhone",
          "hasReceipt",
          "timeline",
        ],
        properties: {
          id: { type: "string", format: "uuid" },
          code: { type: "string" },
          status: { type: "string" },
          kind: { type: "string", enum: ["INTERNAL", "EXTERNAL"] },
          stopCount: { type: "integer" },
          externalBaseFee: { type: "string", nullable: true },
          customerName: { type: "string", nullable: true },
          customerPhone: { type: "string" },
          areaLabel: { type: "string", nullable: true },
          addressLine: { type: "string", nullable: true },
          customerLatitude: { type: "string", nullable: true },
          customerLongitude: { type: "string", nullable: true },
          hasReceipt: { type: "boolean" },
          internalNotes: { type: "string", nullable: true },
          itemCount: { type: "integer" },
          items: {
            type: "array",
            items: {
              type: "object",
              required: ["id", "description", "quantity", "lineAmount"],
              properties: {
                id: { type: "string", format: "uuid" },
                description: { type: "string" },
                quantity: { type: "integer" },
                lineAmount: { type: "string" },
              },
            },
          },
          itemsSubtotal: { type: "string", nullable: true },
          deliveryFee: { type: "string", nullable: true },
          customerTotal: { type: "string", nullable: true },
          commissionRate: { type: "string", nullable: true },
          commissionAmount: { type: "string", nullable: true },
          captainDeliveryEarning: { type: "string", nullable: true },
          currencyCode: { type: "string" },
          assignedCaptainId: { type: "string", format: "uuid", nullable: true },
          assignedCaptainName: { type: "string", nullable: true },
          availableAt: { type: "string", format: "date-time", nullable: true },
          cancelReason: { type: "string", nullable: true },
          invoiceSent: { type: "boolean" },
          invoiceSentAt: { type: "string", format: "date-time", nullable: true },
          timeline: { type: "array", items: { type: "object" } },
        },
      },
      SecurityEvent: {
        type: "object",
        required: ["id", "action", "createdAt"],
        properties: {
          id: { type: "string", format: "uuid" },
          action: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
    },
  },
} as const;

function routeSources(): string[] {
  const moduleUrl = import.meta.url.split("?")[0] ?? import.meta.url;
  const here = path.dirname(fileURLToPath(moduleUrl));
  const compiled =
    here.endsWith(`${path.sep}dist`) ||
    here.includes(`${path.sep}dist${path.sep}`);
  const extension = compiled ? "js" : "ts";
  return ["routes/health", "auth/routes", "staff/routes", "captains/routes", "settings/routes", "orders/routes"].map((name) => {
    const file = path.join(here, `${name}.${extension}`);
    if (!existsSync(file)) {
      throw new Error(`OpenAPI source missing: ${file}`);
    }
    return file;
  });
}

export function createOpenApiSpec(): Record<string, unknown> {
  return swaggerJsdoc({
    definition,
    apis: routeSources(),
  }) as Record<string, unknown>;
}
