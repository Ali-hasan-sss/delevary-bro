import {
  ORDER_KINDS,
  ORDER_STATUSES,
  type OrderStatus,
  type PermissionKey,
} from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import { HttpError } from "../middleware/error-handler.js";
import { readPage, readText } from "../lib/page.js";
import { OrderError, orderStatus, type OrdersService } from "./service.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const money = z.string().trim().regex(/^(0|[1-9]\d{0,11})$/);
const uuid = z.string().regex(UUID);
const reasonSchema = z.object({
  reason: z.string().trim().min(1).max(240),
});
const optionalText = (max: number) =>
  z.union([z.string().trim().max(max), z.null()]).optional();
const createSchema = z
  .object({
    customerName: optionalText(160),
    customerPhone: z.string().trim().min(8).max(20),
    customerId: z.string().uuid().nullable().optional(),
    customerAddressId: z.string().uuid().nullable().optional(),
    purchases: z.string().trim().max(4000).optional().default(""),
    purchasePlace: optionalText(160),
    addressLine: optionalText(500),
    internalNotes: optionalText(500),
    latitude: z.number().gte(-90).lte(90).nullable().optional(),
    longitude: z.number().gte(-180).lte(180).nullable().optional(),
    kind: z.enum(ORDER_KINDS),
    stopCount: z.number().int().min(1).max(100),
    externalBaseFee: money.nullable().optional(),
  })
  .superRefine((body, ctx) => {
    if (body.kind === "EXTERNAL" && (body.externalBaseFee === undefined || body.externalBaseFee === null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["externalBaseFee"],
        message: "required",
      });
    }
  });
const reviseSchema = z.object({
  purchases: z.string().trim().max(4000).optional(),
  stopCount: z.number().int().min(1).max(100).optional(),
  externalBaseFee: money.nullable().optional(),
  waitMinutes: z.number().int().min(0).max(1440).optional(),
});
const purchaseSchema = z.object({
  items: z
    .array(
      z
        .object({
          id: uuid.optional(),
          description: z.string().trim().min(1).max(160).optional(),
          lineAmount: money,
        })
        .superRefine((item, ctx) => {
          if (!item.id && !item.description) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: "required",
            });
          }
        }),
    )
    .min(1)
    .max(40),
});
const receiptSchema = z.object({
  image: z.string().trim().min(32).max(8_000_000),
});
const assignSchema = z.object({ captainId: uuid });
const statusSchema = z.object({ status: z.enum(ORDER_STATUSES) });

function bearer(req: Request): string | undefined {
  const header = req.header("authorization");
  if (!header) {
    return undefined;
  }
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) {
    return undefined;
  }
  return token;
}

function idempotencyKey(req: Request): string | undefined {
  const raw = req.header("idempotency-key")?.trim();
  if (!raw) {
    return undefined;
  }
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(raw)) {
    throw new HttpError(400, "validation_error", "مفتاح التكرار غير صالح");
  }
  return raw;
}

function fail(error: unknown, next: NextFunction): void {
  if (error instanceof ZodError) {
    next(new HttpError(400, "validation_error", "تحقق من البيانات المدخلة"));
    return;
  }
  if (error instanceof OrderError) {
    next(new HttpError(orderStatus(error.code), error.code, error.message));
    return;
  }
  next(error);
}

async function requirePermission(
  auth: AuthService,
  req: Request,
  permission: PermissionKey,
): Promise<AuthPrincipal> {
  const current = await auth.authenticate(bearer(req));
  if (!current) {
    throw new HttpError(401, "unauthenticated", "يلزم تسجيل الدخول");
  }
  if (!current.user.permissions.includes(permission)) {
    throw new HttpError(403, "forbidden", "ليست لديك صلاحية لهذا الإجراء");
  }
  return current;
}

function orderIdOf(req: Request): string {
  const raw = req.params.orderId;
  return uuid.parse(Array.isArray(raw) ? raw[0] : raw);
}

function statusFilter(req: Request): OrderStatus[] | undefined {
  const raw = readText(req.query, "status");
  if (!raw) {
    return undefined;
  }
  const statuses: OrderStatus[] = [];
  for (const part of raw.split(",")) {
    const parsed = z.enum(ORDER_STATUSES).safeParse(part.trim());
    if (!parsed.success) {
      throw new HttpError(400, "validation_error", "حالة الطلب غير صالحة");
    }
    if (!statuses.includes(parsed.data)) {
      statuses.push(parsed.data);
    }
  }
  return statuses;
}

export function ordersRouter(auth: AuthService, orders: OrdersService): Router {
  const router = Router();

  /**
   * @openapi
   * /orders:
   *   get:
   *     tags: [الطلبات]
   *     summary: قائمة الطلبات
   *     description: يتطلب orders.read.all. الأحدث تعديلًا أولًا. البحث بالرمز أو اسم العميل أو الهاتف أو المنطقة أو اسم الكابتن، مع تصفية الحالة. الصفحة افتراضيًا 20. الأجرة تُحسب عند الإنشاء، والطلب يُسلَّم حين يضغط الكابتن تم التسليم.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, minimum: 1, default: 1 }
   *       - in: query
   *         name: pageSize
   *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
   *       - in: query
   *         name: q
   *         schema: { type: string }
   *       - in: query
   *         name: status
   *         description: حالة واحدة أو عدة حالات مفصولة بفاصلة. العدد في counts يتبع البحث ويتجاهل هذا المرشح.
   *         schema: { type: string }
   *       - in: query
   *         name: mine
   *         description: إذا كانت 1 تُرجع فقط الطلبات التي أنشأها المستخدم الحالي.
   *         schema: { type: string, enum: ["1", "true"] }
   *       - in: query
   *         name: invoiceSent
   *         description: 1 للمرسلة، 0 لغير المرسلة. العدد في counts يتجاهل هذا المرشح.
   *         schema: { type: string, enum: ["0", "1", "true", "false"] }
   *     responses:
   *       "200":
   *         description: صفحة من الطلبات
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [orders, page, counts, needsInvoiceCount]
   *               properties:
   *                 orders:
   *                   type: array
   *                   items: { $ref: "#/components/schemas/OrderListItem" }
   *                 page: { $ref: "#/components/schemas/Page" }
   *                 counts: { $ref: "#/components/schemas/OrderStatusCounts" }
   *                 needsInvoiceCount:
   *                   type: integer
   *                   description: طلبات مسلَّمة أو مكتملة لم تُرسل فاتورتها بعد
   *       "400":
   *         description: مرشح غير صالح
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الصلاحية غير متوفرة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *   post:
   *     tags: [الطلبات]
   *     summary: إنشاء طلب متاح
   *     description: يتطلب orders.create. الطلب يُنشأ معلقًا مع أجرة محسوبة من النوع ونقاط التوقف. داخلي يستخدم السعر الأساسي من الإعدادات، وخارجي يستخدم أساسيًا يحدده المنسق.
   *     security: [{ bearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [customerPhone, purchases, kind, stopCount]
   *             properties:
   *               customerName: { type: string, nullable: true }
   *               customerPhone: { type: string }
   *               purchases: { type: string }
   *               purchasePlace: { type: string, nullable: true }
   *               addressLine: { type: string, nullable: true }
   *               internalNotes: { type: string, nullable: true }
   *               latitude: { type: number, nullable: true }
   *               longitude: { type: number, nullable: true }
   *               kind: { type: string, enum: [INTERNAL, EXTERNAL] }
   *               stopCount: { type: integer, minimum: 1, maximum: 100 }
   *               externalBaseFee: { type: string, nullable: true }
   *     responses:
   *       "201":
   *         description: الطلب ولقطته
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [order]
   *               properties:
   *                 order: { $ref: "#/components/schemas/OrderDetail" }
   *       "400":
   *         description: بيانات غير صالحة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الصلاحية غير متوفرة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.get("/", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "orders.read.all");
      const mine = readText(req.query, "mine");
      const invoiceSentRaw = readText(req.query, "invoiceSent");
      const invoiceSent =
        invoiceSentRaw === "1" || invoiceSentRaw === "true"
          ? true
          : invoiceSentRaw === "0" || invoiceSentRaw === "false"
            ? false
            : undefined;
      const listed = await orders.list({
        ...readPage(req.query),
        q: readText(req.query, "q"),
        status: statusFilter(req),
        ...(invoiceSent === undefined ? {} : { invoiceSent }),
        ...(mine === "1" || mine === "true"
          ? { createdById: current.user.id }
          : {}),
      });
      res.json(listed);
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  router.post("/", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "orders.create");
      const body = createSchema.parse(req.body);
      const order = await orders.create(current.user, body);
      res.status(201).json({ order });
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  /**
   * @openapi
   * /orders/available:
   *   get:
   *     tags: [الطلبات]
   *     summary: طابور الطلبات المتاحة
   *     description: يتطلب orders.claim أو dispatch.read. الأحدث أولًا. الحمولة للادعاء فقط، بلا اسم أو هاتف أو عنوان أو ملاحظات أو بنود. إعادة المزامنة بعد الانقطاع تتم بهذا المسار لا بإعادة بث الأحداث.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, minimum: 1, default: 1 }
   *       - in: query
   *         name: pageSize
   *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
   *       - in: query
   *         name: q
   *         schema: { type: string }
   *     responses:
   *       "200":
   *         description: صفحة من الطلبات المتاحة
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [orders, page]
   *               properties:
   *                 orders:
   *                   type: array
   *                   items: { $ref: "#/components/schemas/OrderPreview" }
   *                 page: { $ref: "#/components/schemas/Page" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الصلاحية غير متوفرة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.get("/available", (req, res, next) => {
    void (async () => {
      const current = await auth.authenticate(bearer(req));
      if (!current) {
        throw new HttpError(401, "unauthenticated", "يلزم تسجيل الدخول");
      }
      const allowed =
        current.user.permissions.includes("orders.claim") ||
        current.user.permissions.includes("dispatch.read");
      if (!allowed) {
        throw new HttpError(403, "forbidden", "ليست لديك صلاحية لهذا الإجراء");
      }
      const listed = await orders.available({
        ...readPage(req.query),
        q: readText(req.query, "q"),
      });
      res.json(listed);
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  /**
   * @openapi
   * /orders/mine:
   *   get:
   *     tags: [الطلبات]
   *     summary: طلبات الكابتن الحالي
   *     description: يتطلب orders.read.own. يعيد الطلبات المسندة للكابتن مقسّمة صفحات. بدون status تُرجع الجارية فقط. مرّر status مفصولة بفاصلة لتصفية أخرى مثل DELIVERED,COMPLETED أو CANCELLED، أو كل حالات الكابتن لسجل الطلبات.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, minimum: 1, default: 1 }
   *       - in: query
   *         name: pageSize
   *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
   *       - in: query
   *         name: status
   *         description: حالة أو عدة حالات مفصولة بفاصلة
   *         schema: { type: string }
   *     responses:
   *       "200":
   *         description: صفحة من طلبات الكابتن
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [orders, page]
   *               properties:
   *                 orders:
   *                   type: array
   *                   items: { $ref: "#/components/schemas/OrderDetail" }
   *                 page: { $ref: "#/components/schemas/Page" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الصلاحية غير متوفرة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.get("/mine", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "orders.read.own");
      const listed = await orders.mine(current.user, {
        ...readPage(req.query),
        status: statusFilter(req),
      });
      res.json(listed);
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  /**
   * @openapi
   * /orders/{orderId}:
   *   get:
   *     tags: [الطلبات]
   *     summary: تفاصيل طلب
   *     description: التفاصيل الكاملة لصاحب orders.read.all، أو للكابتن المسند إليه الطلب. غير ذلك تُعاد 404.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: orderId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       "200":
   *         description: الطلب وخطه الزمني
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [order]
   *               properties:
   *                 order: { $ref: "#/components/schemas/OrderDetail" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "404":
   *         description: الطلب غير موجود أو غير ظاهر
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *   patch:
   *     tags: [الطلبات]
   *     summary: تعديل مشتريات طلب سائر
   *     description: يتطلب orders.update. يُستبدل نص المشتريات دون تغيير لقطة العمولة. بعد الإسناد يُبلَّغ الكابتن المستلم. يُرفض بعد التسليم أو الإلغاء.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: orderId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [purchases]
   *             properties:
   *               purchases: { type: string }
   *     responses:
   *       "200":
   *         description: الطلب بعد تعديل المشتريات
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [order]
   *               properties:
   *                 order: { $ref: "#/components/schemas/OrderDetail" }
   *       "400":
   *         description: بيانات غير صالحة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الصلاحية غير متوفرة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "409":
   *         description: الطلب لم يعد قابلًا للتعديل
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.get("/:orderId", (req, res, next) => {
    void (async () => {
      const current = await auth.authenticate(bearer(req));
      if (!current) {
        throw new HttpError(401, "unauthenticated", "يلزم تسجيل الدخول");
      }
      const order = await orders.read(current.user, orderIdOf(req));
      res.json({ order });
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  router.patch("/:orderId", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "orders.update");
      const body = reviseSchema.parse(req.body);
      const order = await orders.revise(current.user, orderIdOf(req), body);
      res.json({ order });
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  /**
   * @openapi
   * /orders/{orderId}/claim:
   *   post:
   *     tags: [الطلبات]
   *     summary: ادعاء طلب متاح
   *     description: يتطلب orders.claim. الصف يُقفل داخل المعاملة، والحد يُفحص بعد قفل صف الكابتن. الفائز واحد. ترويسة Idempotency-Key اختيارية تعيد نفس النتيجة عند التكرار. البث يتم بعد الالتزام.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: orderId
   *         required: true
   *         schema: { type: string, format: uuid }
   *       - in: header
   *         name: Idempotency-Key
   *         schema: { type: string }
   *     responses:
   *       "200":
   *         description: الطلب أصبح مسندًا للكابتن
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [order]
   *               properties:
   *                 order: { $ref: "#/components/schemas/OrderDetail" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الكابتن غير مؤهل
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "409":
   *         description: خُسر الادعاء أو بلغ الحد أو تضارب مفتاح التكرار
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/:orderId/claim", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "orders.claim");
      const order = await orders.claim(
        current.user,
        orderIdOf(req),
        idempotencyKey(req),
      );
      res.json({ order });
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  /**
   * @openapi
   * /orders/{orderId}/assign:
   *   post:
   *     tags: [الطلبات]
   *     summary: إسناد يدوي
   *     description: يتطلب dispatch.assign. الكابتن يجب أن يكون نشطًا ومتاحًا ودون الحد. المتحكم لا يملك هذه الصلاحية افتراضيًا.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: orderId
   *         required: true
   *         schema: { type: string, format: uuid }
   *       - in: header
   *         name: Idempotency-Key
   *         schema: { type: string }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [captainId]
   *             properties:
   *               captainId: { type: string, format: uuid }
   *     responses:
   *       "200":
   *         description: تم الإسناد
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [order]
   *               properties:
   *                 order: { $ref: "#/components/schemas/OrderDetail" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الصلاحية غير متوفرة أو الكابتن غير مؤهل
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "409":
   *         description: الطلب لم يعد متاحًا أو بلغ الكابتن الحد
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/:orderId/assign", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "dispatch.assign");
      const body = assignSchema.parse(req.body);
      const order = await orders.assign(
        current.user,
        orderIdOf(req),
        body.captainId,
        idempotencyKey(req),
      );
      res.json({ order });
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  /**
   * @openapi
   * /orders/{orderId}/release:
   *   post:
   *     tags: [الطلبات]
   *     summary: إفلات الإسناد إلى المتاح
   *     description: يتطلب dispatch.release. مسموح من حالة مُسند فقط. يُغلق صف الإسناد ويبقى في السجل، ويعود الطلب إلى الطابور دون لقطة جديدة.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: orderId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [reason]
   *             properties:
   *               reason: { type: string }
   *     responses:
   *       "200":
   *         description: عاد الطلب إلى المتاح
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [order]
   *               properties:
   *                 order: { $ref: "#/components/schemas/OrderDetail" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الصلاحية غير متوفرة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "409":
   *         description: الحالة لا تسمح بالإفلات
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/:orderId/release", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "dispatch.release");
      const body = reasonSchema.parse(req.body);
      const order = await orders.release(
        current.user,
        orderIdOf(req),
        body.reason,
      );
      res.json({ order });
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  /**
   * @openapi
   * /orders/{orderId}/cancel:
   *   post:
   *     tags: [الطلبات]
   *     summary: إلغاء طلب
   *     description: يتطلب orders.cancel. يُسمح من أي حالة عدا الملغى. يُغلق الإسناد إن وجد. إذا وُجد مصروف أو تحصيل يُرفض الإلغاء حتى يُعكس. لا يُحذف السجل.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: orderId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [reason]
   *             properties:
   *               reason: { type: string }
   *     responses:
   *       "200":
   *         description: أُلغي الطلب
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [order]
   *               properties:
   *                 order: { $ref: "#/components/schemas/OrderDetail" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الصلاحية غير متوفرة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "409":
   *         description: الحالة أو حركة مالية تمنع الإلغاء
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/:orderId/cancel", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "orders.cancel");
      const body = reasonSchema.parse(req.body);
      const order = await orders.cancel(
        current.user,
        orderIdOf(req),
        body.reason,
      );
      res.json({ order });
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  /**
   * @openapi
   * /orders/{orderId}/invoice-sent:
   *   post:
   *     tags: [الطلبات]
   *     summary: تسجيل إرسال فاتورة الزبون
   *     description: يتطلب orders.update. يعلّم أن فاتورة الزبون أُرسلت (مثل واتساب).
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: orderId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       "200":
   *         description: الطلب بعد التحديث
   */
  router.post("/:orderId/invoice-sent", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "orders.update");
      const order = await orders.markInvoiceSent(current.user, orderIdOf(req));
      res.json({ order });
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  /**
   * @openapi
   * /orders/{orderId}/receipt:
   *   post:
   *     tags: [الطلبات]
   *     summary: حفظ صورة فاتورة الشراء
   *     description: يتطلب orders.expense.create وأن يكون المنفّذ الكابتن المسند. الصورة JPEG أو PNG أو WebP حتى 4 ميغابايت، وتُحفظ مع الطلب. يمكن استبدالها قبل الإغلاق.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: orderId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [image]
   *             properties:
   *               image: { type: string, description: "base64 JPEG PNG or WebP" }
   *   get:
   *     tags: [الطلبات]
   *     summary: قراءة صورة الفاتورة
   *     description: لمن يرى تفاصيل الطلب. تُعاد البايتات بنوع الصورة المحفوظ.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: orderId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       "200":
   *         description: ملف الصورة
   *         content:
   *           image/jpeg:
   *             schema: { type: string, format: binary }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "404":
   *         description: لا توجد فاتورة أو الطلب غير ظاهر
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  /**
   * @openapi
   * /orders/{orderId}/purchase:
   *   post:
   *     tags: [الطلبات]
   *     summary: تسجيل أثمان بنود المشتريات واكتمال الشراء
   *     description: يتطلب orders.expense.create. الكابتن المسند يدخل ثمن كل بند، فتُحدَّث اللقطة وتنتقل الحالة إلى في الطريق الى الزبون.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: orderId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [items]
   *             properties:
   *               items:
   *                 type: array
   *                 items:
   *                   type: object
   *                   required: [id, lineAmount]
   *                   properties:
   *                     id: { type: string, format: uuid }
   *                     lineAmount: { type: string, example: "2500" }
   *     responses:
   *       "200":
   *         description: الطلب بعد اكتمال الشراء
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [order]
   *               properties:
   *                 order: { $ref: "#/components/schemas/OrderDetail" }
   */
  router.post("/:orderId/purchase", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "orders.expense.create");
      const body = purchaseSchema.parse(req.body);
      const order = await orders.completePurchase(
        current.user,
        orderIdOf(req),
        body,
      );
      res.json({ order });
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  router.post("/:orderId/receipt", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "orders.expense.create");
      const body = receiptSchema.parse(req.body);
      const order = await orders.saveReceipt(
        current.user,
        orderIdOf(req),
        body.image,
      );
      res.json({ order });
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  router.get("/:orderId/receipt", (req, res, next) => {
    void (async () => {
      const current = await auth.authenticate(bearer(req));
      if (!current) {
        throw new HttpError(401, "unauthenticated", "يلزم تسجيل الدخول");
      }
      const file = await orders.readReceipt(current.user, orderIdOf(req));
      res.type(file.contentType).send(file.bytes);
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  /**
   * @openapi
   * /orders/{orderId}/status:
   *   post:
   *     tags: [الطلبات]
   *     summary: نقل حالة الطلب
   *     description: يتطلب orders.status.update ويجب أن يكون المنفّذ الكابتن المسند. الخطوات مُسند ثم جاري الاستلام ثم تم الاستلام ثم في الطريق ثم تم التسليم. الاكتمال يُرفض حتى يوجد مصروف شراء مسجّل وتحصيل يساوي إجمالي العميل.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: orderId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [status]
   *             properties:
   *               status:
   *                 type: string
   *                 enum: [ASSIGNED, PICKING_UP, PICKED_UP, ON_THE_WAY, DELIVERED, COMPLETED, CANCELLED]
   *     responses:
   *       "200":
   *         description: الحالة الجديدة
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [order]
   *               properties:
   *                 order: { $ref: "#/components/schemas/OrderDetail" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الطلب ليس مسندًا إلى هذا الكابتن
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "409":
   *         description: انتقال غير مسموح أو الاكتمال بلا مصروف وتحصيل
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/:orderId/status", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(
        auth,
        req,
        "orders.status.update",
      );
      const body = statusSchema.parse(req.body);
      const order = await orders.advance(
        current.user,
        orderIdOf(req),
        body.status,
      );
      res.json({ order });
    })().catch((error: unknown) => {
      fail(error, next);
    });
  });

  return router;
}
