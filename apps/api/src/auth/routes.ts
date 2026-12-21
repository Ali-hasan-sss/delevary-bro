import { AUTH_PLATFORMS, normalizePhone, type AuthPlatform } from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import { readPage, readText } from "../lib/page.js";
import { HttpError } from "../middleware/error-handler.js";
import { AuthError, authStatus } from "./errors.js";
import type { AuthPrincipal, AuthService, RequestMeta } from "./service.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const loginSchema = z.object({
  phone: z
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
    }),
  password: z.string().min(1).max(200),
  platform: z.enum(AUTH_PLATFORMS),
  deviceId: z.string().regex(UUID).optional(),
  deviceName: z.string().trim().min(1).max(120).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(20).max(500),
});

const profileSchema = z.object({
  displayName: z.string().trim().min(1).max(160),
  phone: z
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
    }),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
});

function meta(req: Request): RequestMeta {
  const ip = (req.ip || req.socket.remoteAddress || "unknown").slice(0, 64);
  const agent = req.header("user-agent");
  return {
    ipAddress: ip,
    userAgent: agent ? agent.slice(0, 240) : null,
  };
}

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

function fail(error: unknown, next: NextFunction): void {
  if (error instanceof ZodError) {
    next(new HttpError(400, "validation_error", "تحقق من البيانات المدخلة"));
    return;
  }
  if (error instanceof AuthError) {
    next(new HttpError(authStatus(error.code), error.code, error.message));
    return;
  }
  next(error);
}

async function principal(
  auth: AuthService,
  req: Request,
): Promise<AuthPrincipal> {
  const current = await auth.authenticate(bearer(req));
  if (!current) {
    throw new HttpError(401, "unauthenticated", "يلزم تسجيل الدخول");
  }
  return current;
}

export function authRouter(auth: AuthService): Router {
  const router = Router();

  /**
   * @openapi
   * /auth/login:
   *   post:
   *     tags: [الدخول]
   *     summary: تسجيل الدخول برقم الهاتف
   *     description: لا يوجد تسجيل حساب. رقم غير موجود وكلمة مرور خاطئة يعيدان الرسالة نفسها. الحساب الموقوف أو المعطّل يُرفض بعد تطابق كلمة المرور.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [phone, password, platform]
   *             properties:
   *               phone: { type: string, example: "0991000001" }
   *               password: { type: string, format: password }
   *               platform: { type: string, enum: [web, ios, android] }
   *               deviceId: { type: string, format: uuid }
   *               deviceName: { type: string, maxLength: 120 }
   *     responses:
   *       "200":
   *         description: جلسة جديدة. الرموز لا تُعاد في أي سجل.
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/AuthSuccess" }
   *       "400":
   *         description: البيانات المدخلة غير صالحة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "401":
   *         description: رقم الهاتف أو كلمة المرور غير صحيحة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الحساب موقوف أو معطّل
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "429":
   *         description: تجاوز حد محاولات الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/login", (req, res, next) => {
    void (async () => {
      const body = loginSchema.parse(req.body);
      const result = await auth.login(
        {
          phone: body.phone,
          password: body.password,
          platform: body.platform satisfies AuthPlatform,
          deviceId: body.deviceId,
          deviceName: body.deviceName,
        },
        meta(req),
      );
      res.setHeader("cache-control", "no-store");
      res.status(200).json(result);
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /auth/refresh:
   *   post:
   *     tags: [الدخول]
   *     summary: تدوير رمز التحديث
   *     description: يلغي الجلسة الحالية ثم ينشئ جلسة في العائلة والجهاز نفسيهما. إعادة استخدام رمز مُدور تلغي ما تبقى من العائلة.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [refreshToken]
   *             properties:
   *               refreshToken: { type: string }
   *     responses:
   *       "200":
   *         description: رمز وصول ورمز تحديث جديدان
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/AuthSuccess" }
   *       "401":
   *         description: الجلسة منتهية أو الرمز ملغى
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "403":
   *         description: الحساب لم يعد متاحًا
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/refresh", (req, res, next) => {
    void (async () => {
      const body = refreshSchema.parse(req.body);
      const result = await auth.refresh(body.refreshToken, meta(req));
      res.setHeader("cache-control", "no-store");
      res.status(200).json(result);
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /auth/logout:
   *   post:
   *     tags: [الدخول]
   *     summary: تسجيل الخروج وإبطال الجلسة الحالية
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       "204":
   *         description: أُبطلت الجلسة. لا جسم للرد.
   *       "401":
   *         description: لا توجد جلسة صالحة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/logout", (req, res, next) => {
    void (async () => {
      const current = await principal(auth, req);
      await auth.logout(current);
      res.status(204).send();
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /auth/me:
   *   get:
   *     tags: [الدخول]
   *     summary: المستخدم الحالي وأدواره وصلاحياته
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       "200":
   *         description: بيانات المستخدم من قاعدة البيانات، لا من الرمز وحده
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [user]
   *               properties:
   *                 user: { $ref: "#/components/schemas/AuthUser" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.get("/profile", (req, res, next) => {
    void (async () => {
      const current = await principal(auth, req);
      const profile = await auth.profile(current);
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ profile });
    })().catch((error: unknown) => fail(error, next));
  });

  router.patch("/profile", (req, res, next) => {
    void (async () => {
      const current = await principal(auth, req);
      const body = profileSchema.parse(req.body);
      const profile = await auth.updateProfile(current, body);
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ profile });
    })().catch((error: unknown) => fail(error, next));
  });

  router.get("/me", (req, res, next) => {
    void (async () => {
      const current = await principal(auth, req);
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ user: current.user });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /auth/security-events:
   *   get:
   *     tags: [الدخول]
   *     summary: آخر أحداث الدخول الأمنية
   *     description: يتطلب الصلاحية audit.read. إخفاء العنصر في الواجهة لا يغني عن هذا الفحص. النتائج صفحات، والبحث يطابق نص الإجراء.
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
   *         description: صفحة من الأحداث بلا كلمات مرور أو رموز
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [events, page]
   *               properties:
   *                 events:
   *                   type: array
   *                   items: { $ref: "#/components/schemas/SecurityEvent" }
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
  router.get("/security-events", (req, res, next) => {
    void (async () => {
      const current = await principal(auth, req);
      if (!current.user.permissions.includes("audit.read")) {
        throw new HttpError(403, "forbidden", "ليست لديك صلاحية لهذا الإجراء");
      }
      const listed = await auth.securityEvents({
        ...readPage(req.query),
        q: readText(req.query, "q"),
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /auth/password:
   *   post:
   *     tags: [الدخول]
   *     summary: تغيير كلمة مرور المستخدم الحالي
   *     description: يتطلب كلمة المرور الحالية. تُلغى الجلسات الأخرى ويبقى هذا الجهاز. لا يوجد إعادة تعيين بالبريد.
   *     security: [{ bearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [currentPassword, newPassword]
   *             properties:
   *               currentPassword: { type: string, format: password }
   *               newPassword: { type: string, format: password, minLength: 8, maxLength: 200 }
   *     responses:
   *       "204":
   *         description: تم التغيير. لا تُعاد كلمة المرور.
   *       "400":
   *         description: كلمة المرور الحالية خاطئة أو الجديدة مطابقة أو البيانات غير صالحة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "401":
   *         description: يلزم تسجيل الدخول
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/password", (req, res, next) => {
    void (async () => {
      const current = await principal(auth, req);
      const body = passwordSchema.parse(req.body);
      await auth.changePassword(
        current,
        body.currentPassword,
        body.newPassword,
      );
      res.status(204).send();
    })().catch((error: unknown) => fail(error, next));
  });

  return router;
}
