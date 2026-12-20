import {
  CAPTAIN_AVAILABILITY,
  USER_STATUSES,
  type PermissionKey,
} from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import { readPage, readText } from "../lib/page.js";
import { HttpError } from "../middleware/error-handler.js";
import {
  CaptainError,
  captainStatus,
  type CaptainsService,
} from "./service.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const profileSchema = z.object({
  availability: z.enum(CAPTAIN_AVAILABILITY),
  notes: z
    .union([z.string().trim().max(500), z.null()])
    .transform((value) => (value && value.length > 0 ? value : null)),
});

const limitSchema = z.object({
  maxActiveOrders: z.number().int().min(1).max(100),
});

const availabilitySchema = z.object({
  availability: z.enum(CAPTAIN_AVAILABILITY),
});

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

function captainIdOf(req: Request): string {
  const raw = req.params.captainId;
  return z
    .string()
    .regex(UUID)
    .parse(Array.isArray(raw) ? raw[0] : raw);
}

function fail(error: unknown, next: NextFunction): void {
  if (error instanceof ZodError) {
    next(new HttpError(400, "validation_error", "تحقق من البيانات المدخلة"));
    return;
  }
  if (error instanceof CaptainError) {
    next(new HttpError(captainStatus(error.code), error.code, error.message));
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

export function captainsRouter(
  auth: AuthService,
  captains: CaptainsService,
): Router {
  const router = Router();

  /**
   * @openapi
   * /captains:
   *   get:
   *     tags: [الكباتن]
   *     summary: قائمة ملفات الكباتن
   *     description: يتطلب captains.read. يعرض التوفر والحد والعدد النشط وسبب منع الاستلام. البحث بالاسم أو الهاتف، مع تصفية الحالة والتوفر.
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
   *         schema: { type: string, enum: [ACTIVE, SUSPENDED, DEACTIVATED] }
   *       - in: query
   *         name: availability
   *         schema: { type: string, enum: [AVAILABLE, UNAVAILABLE] }
   *     responses:
   *       "200":
   *         description: صفحة من الملفات
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [captains, page]
   *               properties:
   *                 captains:
   *                   type: array
   *                   items: { $ref: "#/components/schemas/CaptainProfile" }
   *                 page: { $ref: "#/components/schemas/Page" }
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
   */
  router.get("/", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "captains.read");
      const filters = z
        .object({
          status: z.union([z.literal(""), z.enum(USER_STATUSES)]),
          availability: z.union([z.literal(""), z.enum(CAPTAIN_AVAILABILITY)]),
        })
        .parse({
          status: readText(req.query, "status"),
          availability: readText(req.query, "availability"),
        });
      const listed = await captains.list({
        ...readPage(req.query),
        q: readText(req.query, "q"),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.availability ? { availability: filters.availability } : {}),
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /captains/me:
   *   get:
   *     tags: [الكباتن]
   *     summary: ملف الكابتن الحالي
   *     description: يتطلب captains.read.own.
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       "200":
   *         description: الملف
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [captain]
   *               properties:
   *                 captain: { $ref: "#/components/schemas/CaptainProfile" }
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
   *       "404":
   *         description: لا يوجد ملف
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.get("/me", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "captains.read.own");
      const [captain, stats] = await Promise.all([
        captains.own(current.user.id),
        captains.ownStats(current.user.id),
      ]);
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ captain, stats });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /captains/me/reports:
   *   get:
   *     tags: [الكباتن]
   *     summary: تقرير عمل شهري للكابتن الحالي
   *     description: يتطلب captains.read.own. يشمل الطلبات المكتملة والمسددة خلال الشهر.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: query
   *         name: year
   *         schema: { type: integer }
   *       - in: query
   *         name: month
   *         schema: { type: integer, minimum: 1, maximum: 12 }
   *     responses:
   *       "200":
   *         description: التقرير
   */
  router.get("/me/reports", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "captains.read.own");
      const now = new Date();
      const yearRaw = Array.isArray(req.query.year)
        ? req.query.year[0]
        : req.query.year;
      const monthRaw = Array.isArray(req.query.month)
        ? req.query.month[0]
        : req.query.month;
      const year =
        yearRaw !== undefined
          ? z.coerce.number().int().parse(yearRaw)
          : now.getFullYear();
      const month =
        monthRaw !== undefined
          ? z.coerce.number().int().min(1).max(12).parse(monthRaw)
          : now.getMonth() + 1;
      const report = await captains.ownMonthlyReport(
        current.user.id,
        year,
        month,
      );
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ report });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /captains/{captainId}/detail:
   *   get:
   *     tags: [الكباتن]
   *     summary: تفاصيل الكابتن التشغيلية والمالية
   *     description: يتطلب captains.read. يعرض العهدة القائمة والمعدات وإحصاءات الطلبات والعمولة المستحقة.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: captainId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       "200":
   *         description: التفاصيل
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   *       "404":
   *         description: الملف غير موجود
   */
  router.get("/:captainId/detail", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "captains.read");
      const detail = await captains.detail(captainIdOf(req));
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ detail });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /captains/{captainId}/orders:
   *   get:
   *     tags: [الكباتن]
   *     summary: طلبات الكابتن وعمولة كل طلب
   *     description: يتطلب captains.read. القائمة مقسّمة صفحات.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: captainId
   *         required: true
   *         schema: { type: string, format: uuid }
   *       - in: query
   *         name: page
   *         schema: { type: integer, minimum: 1 }
   *       - in: query
   *         name: pageSize
   *         schema: { type: integer, minimum: 1, maximum: 100 }
   *     responses:
   *       "200":
   *         description: الطلبات
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   *       "404":
   *         description: الملف غير موجود
   */
  router.get("/:captainId/orders", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "captains.read");
      const listed = await captains.orders(captainIdOf(req), readPage(req.query));
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /captains/me/availability:
   *   post:
   *     tags: [الكباتن]
   *     summary: تبديل توفر الكابتن الحالي
   *     description: يتطلب captains.read.own وحسابًا نشطًا. الموقوف أو المعطل يُرفض.
   *     security: [{ bearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [availability]
   *             properties:
   *               availability: { type: string, enum: [AVAILABLE, UNAVAILABLE] }
   *     responses:
   *       "200":
   *         description: الملف بعد التبديل
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [captain]
   *               properties:
   *                 captain: { $ref: "#/components/schemas/CaptainProfile" }
   *       "400":
   *         description: البيانات غير صالحة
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
   *         description: الحساب غير نشط
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.get("/locations", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "dispatch.read");
      const pins = await captains.locations();
      res.set("Cache-Control", "no-store");
      res.status(200).json({ captains: pins });
    })().catch((error: unknown) => fail(error, next));
  });

  const locationSchema = z.object({
    latitude: z.number().gte(-90).lte(90),
    longitude: z.number().gte(-180).lte(180),
  });

  router.post("/me/location", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "captains.read.own");
      const body = locationSchema.parse(req.body);
      const captain = await captains.reportLocation(
        current.user,
        body.latitude,
        body.longitude,
      );
      res.status(200).json({ captain });
    })().catch((error: unknown) => fail(error, next));
  });

  router.post("/me/availability", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "captains.read.own");
      const body = availabilitySchema.parse(req.body);
      const captain = await captains.setOwnAvailability(
        current.user,
        body.availability,
      );
      res.status(200).json({ captain });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /captains/{captainId}:
   *   patch:
   *     tags: [الكباتن]
   *     summary: تعديل التوفر أو الملاحظة
   *     description: يتطلب captains.manage. لا يصبح الموقوف متاحًا.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: captainId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [availability, notes]
   *             properties:
   *               availability: { type: string, enum: [AVAILABLE, UNAVAILABLE] }
   *               notes: { type: string, nullable: true }
   *     responses:
   *       "200":
   *         description: الملف بعد التعديل
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [captain]
   *               properties:
   *                 captain: { $ref: "#/components/schemas/CaptainProfile" }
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
   *       "404":
   *         description: الملف غير موجود
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "409":
   *         description: الحساب غير نشط
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.patch("/:captainId", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "captains.manage");
      const body = profileSchema.parse(req.body);
      const captain = await captains.updateProfile(
        current.user,
        captainIdOf(req),
        body,
      );
      res.status(200).json({ captain });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /captains/{captainId}/limit:
   *   patch:
   *     tags: [الكباتن]
   *     summary: ضبط حد الطلبات النشطة لكابتن واحد
   *     description: يتطلب captains.limits.manage. الحد من 1 إلى 100 ومستقل عن بقية الكباتن.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: captainId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [maxActiveOrders]
   *             properties:
   *               maxActiveOrders: { type: integer, minimum: 1, maximum: 100 }
   *     responses:
   *       "200":
   *         description: الملف بعد ضبط الحد
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [captain]
   *               properties:
   *                 captain: { $ref: "#/components/schemas/CaptainProfile" }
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
   *       "404":
   *         description: الملف غير موجود
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.patch("/:captainId/limit", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(
        auth,
        req,
        "captains.limits.manage",
      );
      const body = limitSchema.parse(req.body);
      const captain = await captains.updateLimit(
        current.user,
        captainIdOf(req),
        body.maxActiveOrders,
      );
      res.status(200).json({ captain });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /captains/{captainId}/suspend:
   *   post:
   *     tags: [الكباتن]
   *     summary: إيقاف كابتن
   *     description: يتطلب captains.manage. يضبط الحالة SUSPENDED والتوفر مغلق ويلغي الجلسات. الموقوف لا يستلم طلبًا.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: captainId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       "200":
   *         description: الملف بعد الإيقاف
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [captain]
   *               properties:
   *                 captain: { $ref: "#/components/schemas/CaptainProfile" }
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
   *         description: الحساب معطل
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/:captainId/suspend", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "captains.manage");
      const captain = await captains.suspend(current.user, captainIdOf(req));
      res.status(200).json({ captain });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /captains/{captainId}/resume:
   *   post:
   *     tags: [الكباتن]
   *     summary: إعادة كابتن موقوف
   *     description: يتطلب captains.manage. يعيد ACTIVE ويبقي التوفر مغلقًا إلى أن يُفتح.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: captainId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       "200":
   *         description: الملف بعد الإعادة
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [captain]
   *               properties:
   *                 captain: { $ref: "#/components/schemas/CaptainProfile" }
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
   *         description: الحساب معطل
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/:captainId/resume", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "captains.manage");
      const captain = await captains.resume(current.user, captainIdOf(req));
      res.status(200).json({ captain });
    })().catch((error: unknown) => fail(error, next));
  });

  return router;
}
