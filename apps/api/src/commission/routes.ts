import { COMMISSION_SCOPES, businessDate, type PermissionKey } from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import { readPage, readText } from "../lib/page.js";
import { HttpError } from "../middleware/error-handler.js";
import {
  CommissionError,
  commissionStatus,
  type CommissionService,
} from "./service.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const RULE_STATES = ["open", "closed"] as const;

const createSchema = z
  .object({
    scope: z.enum(COMMISSION_SCOPES),
    captainId: z.string().regex(UUID).nullable(),
    rate: z.string().trim().min(1).max(16),
    priority: z.number().int().min(-1000).max(1000),
    effectiveFrom: z.string().regex(DAY),
    effectiveTo: z.string().regex(DAY).nullable(),
    note: z
      .union([z.string().trim().max(240), z.null()])
      .transform((value) => (value && value.length > 0 ? value : null)),
  })
  .superRefine((value, context) => {
    if (value.scope === "COMPANY" && value.captainId) {
      context.addIssue({ code: "custom", message: "قاعدة الشركة بلا كابتن" });
    }
    if (value.scope === "CAPTAIN" && !value.captainId) {
      context.addIssue({ code: "custom", message: "قاعدة الكابتن تحتاج ملفًا" });
    }
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom) {
      context.addIssue({ code: "custom", message: "تاريخ النهاية قبل البداية" });
    }
  });

const closeSchema = z.object({
  effectiveTo: z.string().regex(DAY),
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

function ruleIdOf(req: Request): string {
  const raw = req.params.ruleId;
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
  if (error instanceof CommissionError) {
    next(
      new HttpError(commissionStatus(error.code), error.code, error.message),
    );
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

export function commissionRouter(
  auth: AuthService,
  commission: CommissionService,
): Router {
  const router = Router();

  /**
   * @openapi
   * /commission-rules:
   *   get:
   *     tags: [العمولة]
   *     summary: قائمة قواعد العمولة
   *     description: يتطلب commission.read. النسبة كسر من 0 إلى 1. البحث في الملاحظة أو اسم الكابتن، مع تصفية النطاق والحالة المفتوحة أو المقفلة.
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
   *         name: scope
   *         schema: { type: string, enum: [COMPANY, CAPTAIN] }
   *       - in: query
   *         name: state
   *         schema: { type: string, enum: [open, closed] }
   *     responses:
   *       "200":
   *         description: صفحة من القواعد
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [rules, page]
   *               properties:
   *                 rules:
   *                   type: array
   *                   items: { $ref: "#/components/schemas/CommissionRule" }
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
   *   post:
   *     tags: [العمولة]
   *     summary: إنشاء قاعدة عمولة
   *     description: يتطلب commission.manage. القاعدة لا تُعدَّل بعد الإنشاء إلا بإقفال تاريخ النهاية. قاعدة الكابتن تتقدم على قاعدة الشركة.
   *     security: [{ bearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [scope, captainId, rate, priority, effectiveFrom, effectiveTo, note]
   *             properties:
   *               scope: { type: string, enum: [COMPANY, CAPTAIN] }
   *               captainId: { type: string, format: uuid, nullable: true }
   *               rate: { type: string, example: "0.200000" }
   *               priority: { type: integer }
   *               effectiveFrom: { type: string, format: date }
   *               effectiveTo: { type: string, format: date, nullable: true }
   *               note: { type: string, nullable: true }
   *     responses:
   *       "201":
   *         description: القاعدة المنشأة
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [rule]
   *               properties:
   *                 rule: { $ref: "#/components/schemas/CommissionRule" }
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
   */
  router.get("/", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "commission.read");
      const filters = z
        .object({
          scope: z.union([z.literal(""), z.enum(COMMISSION_SCOPES)]),
          state: z.union([z.literal(""), z.enum(RULE_STATES)]),
        })
        .parse({
          scope: readText(req.query, "scope"),
          state: readText(req.query, "state"),
        });
      const listed = await commission.list({
        ...readPage(req.query),
        q: readText(req.query, "q"),
        ...(filters.scope ? { scope: filters.scope } : {}),
        ...(filters.state ? { state: filters.state } : {}),
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  router.post("/", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "commission.manage");
      const body = createSchema.parse(req.body);
      const rule = await commission.create(current.user, body);
      res.status(201).json({ rule });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /commission-rules/preview:
   *   get:
   *     tags: [العمولة]
   *     summary: القاعدة التي ستُستخدم لكابتن في يوم عمل
   *     description: يتطلب commission.read. الاختيار حتمي، وإن لم توجد قاعدة سارية تُعاد 409 بلا نسبة مخترعة.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: query
   *         name: captainId
   *         required: true
   *         schema: { type: string, format: uuid }
   *       - in: query
   *         name: on
   *         required: false
   *         schema: { type: string, format: date }
   *     responses:
   *       "200":
   *         description: القاعدة المختارة
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [on, rule]
   *               properties:
   *                 on: { type: string, format: date }
   *                 rule: { $ref: "#/components/schemas/CommissionRule" }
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
   *         description: لا توجد قاعدة سارية
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.get("/preview", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "commission.read");
      const query = z
        .object({
          captainId: z.string().regex(UUID),
          on: z.string().regex(DAY).optional(),
        })
        .parse({
          on: typeof req.query.on === "string" ? req.query.on : undefined,
          captainId:
            typeof req.query.captainId === "string" ? req.query.captainId : "",
        });
      const result = await commission.preview({
        captainId: query.captainId,
        on: query.on ?? businessDate(new Date()),
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json(result);
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /commission-rules/{ruleId}/close:
   *   post:
   *     tags: [العمولة]
   *     summary: إقفال سريان قاعدة
   *     description: يتطلب commission.manage. يضبط تاريخ النهاية فقط ولا يغيّر النسبة.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: ruleId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [effectiveTo]
   *             properties:
   *               effectiveTo: { type: string, format: date }
   *     responses:
   *       "200":
   *         description: القاعدة بعد الإقفال
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [rule]
   *               properties:
   *                 rule: { $ref: "#/components/schemas/CommissionRule" }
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
   *         description: القاعدة غير موجودة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   *       "409":
   *         description: القاعدة مقفلة
   *         content:
   *           application/json:
   *             schema: { $ref: "#/components/schemas/ErrorBody" }
   */
  router.post("/:ruleId/close", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "commission.manage");
      const body = closeSchema.parse(req.body);
      const rule = await commission.close(
        current.user,
        ruleIdOf(req),
        body.effectiveTo,
      );
      res.status(200).json({ rule });
    })().catch((error: unknown) => fail(error, next));
  });

  return router;
}
