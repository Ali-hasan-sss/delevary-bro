import {
  ROLE_KEYS,
  USER_STATUSES,
  normalizePhone,
  type PermissionKey,
} from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import { readPage, readText } from "../lib/page.js";
import { HttpError } from "../middleware/error-handler.js";
import { StaffError, staffStatus, type StaffService } from "./service.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const phoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .transform((value, context) => {
    const phone = normalizePhone(value);
    if (!phone) {
      context.addIssue({ code: "custom", message: "رقم الهاتف غير صالح" });
      return z.NEVER;
    }
    return phone;
  });

const limitSchema = z.number().int().min(1).max(100);

const createSchema = z.object({
  displayName: z.string().trim().min(1).max(160),
  password: z.string().min(8).max(200),
  role: z.enum(ROLE_KEYS),
  phone: phoneSchema,
  maxActiveOrders: limitSchema.optional(),
});

const resetSchema = z.object({
  password: z.string().min(8).max(200),
});

const updateSchema = z.object({
  displayName: z.string().trim().min(1).max(160),
  phone: phoneSchema,
  role: z.enum(ROLE_KEYS),
  maxActiveOrders: limitSchema.optional(),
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

function userIdOf(req: Request): string {
  const raw = req.params.userId;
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
  if (error instanceof StaffError) {
    next(new HttpError(staffStatus(error.code), error.code, error.message));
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

export function staffRouter(auth: AuthService, staff: StaffService): Router {
  const router = Router();

  /**
   * @openapi
   * /staff:
   *   get:
   *     tags: [الموظفون]
   *     summary: قائمة حسابات الموظفين
   *     description: يتطلب staff.read. حساب النظام مخفي. لا تُعاد تجزئة كلمة المرور. البحث بالاسم أو الهاتف، مع تصفية الدور والحالة، والصفحة افتراضيًا 20.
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
   *         name: role
   *         schema: { type: string, enum: [ADMIN, CONTROLLER, CAPTAIN] }
   *       - in: query
   *         name: status
   *         schema: { type: string, enum: [ACTIVE, SUSPENDED, DEACTIVATED] }
   *     responses:
   *       "200":
   *         description: صفحة من الحسابات وأدوارها
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [staff, page]
   *               properties:
   *                 staff:
   *                   type: array
   *                   items: { $ref: "#/components/schemas/StaffAccount" }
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
      await requirePermission(auth, req, "staff.read");
      const filters = z
        .object({
          role: z.union([z.literal(""), z.enum(ROLE_KEYS)]),
          status: z.union([z.literal(""), z.enum(USER_STATUSES)]),
        })
        .parse({
          role: readText(req.query, "role"),
          status: readText(req.query, "status"),
        });
      const listed = await staff.list({
        ...readPage(req.query),
        q: readText(req.query, "q"),
        ...(filters.role ? { role: filters.role } : {}),
        ...(filters.status ? { status: filters.status } : {}),
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /staff/roles:
   *   get:
   *     tags: [الموظفون]
   *     summary: الأدوار المتاحة عند إنشاء حساب
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       "200":
   *         description: مفاتيح الأدوار وأسماؤها العربية
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [roles]
   *               properties:
   *                 roles:
   *                   type: array
   *                   items:
   *                     type: object
   *                     required: [key, name]
   *                     properties:
   *                       key: { type: string, enum: [ADMIN, CONTROLLER, CAPTAIN] }
   *                       name: { type: string }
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
  router.get("/roles", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "staff.create");
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ roles: staff.roles() });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /staff:
   *   post:
   *     tags: [الموظفون]
   *     summary: إنشاء حساب موظف
   *     description: يتطلب staff.create. المدير فقط يملكها في البذر. اسم المستخدم يولَّد على الخادم من رقم الهاتف، والرقم فريد. لا يوجد تسجيل عام. حساب الكابتن يأخذ حد الطلبات النشطة من الطلب، والافتراضي 3، ويبدأ التوفر مغلقًا.
   *     security: [{ bearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [displayName, password, role, phone]
   *             properties:
   *               displayName: { type: string }
   *               password: { type: string, format: password, minLength: 8 }
   *               role: { type: string, enum: [ADMIN, CONTROLLER, CAPTAIN] }
   *               phone: { type: string, example: "0991000099" }
   *               maxActiveOrders: { type: integer, minimum: 1, maximum: 100, default: 3 }
   *     responses:
   *       "201":
   *         description: الحساب الجديد بلا كلمة المرور
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [staff]
   *               properties:
   *                 staff: { $ref: "#/components/schemas/StaffAccount" }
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
   *         description: رقم الهاتف مستخدم
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "staff.create");
      const body = createSchema.parse(req.body);
      const account = await staff.create(current.user, body);
      res.status(201).json({ staff: account });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /staff/{userId}/detail:
   *   get:
   *     tags: [الموظفون]
   *     summary: تفاصيل الموظف
   *     description: يتطلب staff.read. يعرض المعدات بحوزته، وإن كان كابتنًا فالعهدة وإحصاءات الطلبات والعمولة.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: userId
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
   *         description: الحساب غير موجود
   */
  router.get("/:userId/detail", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "staff.read");
      const detail = await staff.detail(userIdOf(req));
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ detail });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /staff/{userId}/orders:
   *   get:
   *     tags: [الموظفون]
   *     summary: طلبات الموظف
   *     description: يتطلب staff.read. إن كان الحساب كابتنًا تُعرض طلباته مع عمولة كل طلب. القائمة مقسّمة صفحات.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: userId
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
   *         description: الحساب غير موجود
   */
  router.get("/:userId/orders", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "staff.read");
      const listed = await staff.orders(userIdOf(req), readPage(req.query));
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /staff/{userId}/deactivate:
   *   post:
   *     tags: [الموظفون]
   *     summary: تعطيل حساب موظف
   *     description: يتطلب staff.deactivate. يرفض التعطيل إن بقيت عهدة نقد أو معدات. يلغي الجلسات. لا يعطّل آخر مدير نشط ولا حساب المنفّذ نفسه.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: userId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       "204":
   *         description: تم التعطيل
   *       "400":
   *         description: آخر مدير أو الحساب نفسه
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
   *       "404":
   *         description: الحساب غير موجود
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/:userId/deactivate", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "staff.deactivate");
      await staff.deactivate(current.user, userIdOf(req));
      res.status(204).send();
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /staff/{userId}/password:
   *   post:
   *     tags: [الموظفون]
   *     summary: تعيين كلمة مرور لحساب آخر
   *     description: يتطلب staff.update. يلغي كل جلسات ذلك الحساب. تغيير كلمة المرور الشخصية يتم عبر POST /auth/password.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: userId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [password]
   *             properties:
   *               password: { type: string, format: password, minLength: 8 }
   *     responses:
   *       "204":
   *         description: تم التعيين. لا تُعاد كلمة المرور.
   *       "400":
   *         description: البيانات غير صالحة أو الحساب هو حساب المنفّذ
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
   *       "404":
   *         description: الحساب غير موجود
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/:userId/password", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "staff.update");
      const body = resetSchema.parse(req.body);
      await staff.resetPassword(current.user, userIdOf(req), body.password);
      res.status(204).send();
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /staff/{userId}:
   *   patch:
   *     tags: [الموظفون]
   *     summary: تعديل اسم الموظف أو هاتفه أو دوره
   *     description: يتطلب staff.update. تغيير الدور إلى كابتن ينشئ ملفًا بحد الطلبات المرسل، والافتراضي 3، إن لم يوجد ملف. لا يُحذف الملف عند مغادرة دور الكابتن.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: userId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [displayName, role, phone]
   *             properties:
   *               displayName: { type: string }
   *               phone: { type: string }
   *               role: { type: string, enum: [ADMIN, CONTROLLER, CAPTAIN] }
   *               maxActiveOrders: { type: integer, minimum: 1, maximum: 100 }
   *     responses:
   *       "200":
   *         description: الحساب بعد التعديل
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [staff]
   *               properties:
   *                 staff: { $ref: "#/components/schemas/StaffAccount" }
   *       "400":
   *         description: البيانات غير صالحة أو آخر مدير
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
   *       "404":
   *         description: الحساب غير موجود
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "409":
   *         description: رقم الهاتف مستخدم
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *   delete:
   *     tags: [الموظفون]
   *     summary: حذف حساب بلا سجلات مرتبطة
   *     description: يتطلب staff.deactivate. يُرفض الحذف إذا كان الحساب فاعلًا في التدقيق أو مرتبطًا بسجلات تشغيل. التعطيل يبقى البديل.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: userId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       "204":
   *         description: تم الحذف
   *       "400":
   *         description: الحساب نفسه أو آخر مدير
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
   *       "404":
   *         description: الحساب غير موجود
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "409":
   *         description: الحساب مرتبط بسجلات
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.patch("/:userId", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "staff.update");
      const body = updateSchema.parse(req.body);
      const account = await staff.update(current.user, userIdOf(req), {
        displayName: body.displayName,
        phone: body.phone,
        role: body.role,
        ...(body.maxActiveOrders === undefined
          ? {}
          : { maxActiveOrders: body.maxActiveOrders }),
      });
      res.status(200).json({ staff: account });
    })().catch((error: unknown) => fail(error, next));
  });

  router.delete("/:userId", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "staff.deactivate");
      await staff.remove(current.user, userIdOf(req));
      res.status(204).send();
    })().catch((error: unknown) => fail(error, next));
  });

  return router;
}
