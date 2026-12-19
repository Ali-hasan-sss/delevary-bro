import type { PermissionKey } from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import { HttpError } from "../middleware/error-handler.js";
import {
  SettingsError,
  settingsStatus,
  type SettingsService,
} from "./service.js";

const money = z.string().trim().regex(/^(0|[1-9]\d{0,11})$/);
const bodySchema = z
  .object({
    commissionPercent: z.string().trim().min(1).max(16).optional(),
    orderBaseFee: money.optional(),
    stopFee: money.optional(),
    waitBlockFee: money.optional(),
  })
  .refine(
    (body) =>
      body.commissionPercent !== undefined ||
      body.orderBaseFee !== undefined ||
      body.stopFee !== undefined ||
      body.waitBlockFee !== undefined,
    { message: "empty" },
  );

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
  if (error instanceof SettingsError) {
    next(new HttpError(settingsStatus(error.code), error.code, error.message));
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

export function settingsRouter(
  auth: AuthService,
  settings: SettingsService,
): Router {
  const router = Router();

  /**
   * @openapi
   * /settings:
   *   get:
   *     tags: [الإعدادات]
   *     summary: إعدادات الشركة
   *     description: يتطلب settings.read. العمولة ونسبة التسعير الأساسي وسعر نقطة التوقف.
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       "200":
   *         description: الإعدادات
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [settings]
   *               properties:
   *                 settings: { $ref: "#/components/schemas/CompanySettings" }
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
   *   patch:
   *     tags: [الإعدادات]
   *     summary: تعديل إعدادات التسعير والعمولة
   *     description: يتطلب settings.manage. أي من نسبة العمولة أو السعر الأساسي أو سعر نقطة التوقف. التغيير لا يعيد حساب طلبات سابقة.
   *     security: [{ bearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               commissionPercent: { type: string, example: "20" }
   *               orderBaseFee: { type: string, example: "5000" }
   *               stopFee: { type: string, example: "1000" }
   *               waitBlockFee: { type: string, example: "10" }
   *     responses:
   *       "200":
   *         description: الإعدادات بعد الحفظ
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [settings]
   *               properties:
   *                 settings: { $ref: "#/components/schemas/CompanySettings" }
   *       "400":
   *         description: قيمة غير صالحة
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
      await requirePermission(auth, req, "settings.read");
      const view = await settings.get();
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ settings: view });
    })().catch((error: unknown) => fail(error, next));
  });

  router.patch("/", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "settings.manage");
      const body = bodySchema.parse(req.body);
      const view = await settings.update(current.user, body);
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ settings: view });
    })().catch((error: unknown) => fail(error, next));
  });

  return router;
}
