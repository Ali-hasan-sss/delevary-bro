import {
  EQUIPMENT_CONDITIONS,
  type PermissionKey,
} from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import { readPage, readText } from "../lib/page.js";
import { HttpError } from "../middleware/error-handler.js";
import {
  EquipmentError,
  equipmentStatus,
  type EquipmentService,
} from "./service.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  if (error instanceof EquipmentError) {
    next(new HttpError(equipmentStatus(error.code), error.code, error.message));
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

export function equipmentRouter(
  auth: AuthService,
  equipment: EquipmentService,
): Router {
  const router = Router();

  /**
   * @openapi
   * /equipment/types:
   *   get:
   *     tags: [المعدات]
   *     summary: أنواع المعدات
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       "200":
   *         description: القائمة
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   */
  router.get("/types", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "equipment.read");
      const types = await equipment.listTypes();
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ types });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /equipment/types:
   *   post:
   *     tags: [المعدات]
   *     summary: إنشاء نوع معدة
   *     security: [{ bearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [code, name]
   *             properties:
   *               code: { type: string }
   *               name: { type: string }
   *     responses:
   *       "201":
   *         description: النوع
   *       "400":
   *         description: بيانات غير صالحة
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   */
  router.post("/types", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "equipment.manage");
      const body = z
        .object({
          code: z.string().trim().min(2).max(32),
          name: z.string().trim().min(2).max(80),
        })
        .parse(req.body);
      const type = await equipment.createType(current.user, body);
      res.status(201).json({ type });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /equipment/items:
   *   get:
   *     tags: [المعدات]
   *     summary: قطع المعدات
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer }
   *       - in: query
   *         name: pageSize
   *         schema: { type: integer }
   *       - in: query
   *         name: q
   *         schema: { type: string }
   *       - in: query
   *         name: availableOnly
   *         schema: { type: string, enum: ["1", "true"] }
   *     responses:
   *       "200":
   *         description: صفحة القطع
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   */
  router.get("/items", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "equipment.read");
      const availableRaw = readText(req.query, "availableOnly");
      const listed = await equipment.listItems({
        ...readPage(req.query),
        q: readText(req.query, "q"),
        availableOnly:
          availableRaw === "1" || availableRaw.toLowerCase() === "true",
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /equipment/items:
   *   post:
   *     tags: [المعدات]
   *     summary: تسجيل قطعة
   *     security: [{ bearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [typeId, assetCode]
   *             properties:
   *               typeId: { type: string, format: uuid }
   *               assetCode: { type: string }
   *               notes: { type: string, nullable: true }
   *     responses:
   *       "201":
   *         description: القطعة
   *       "400":
   *         description: بيانات غير صالحة
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   */
  router.post("/items", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "equipment.manage");
      const body = z
        .object({
          typeId: z.string().regex(UUID),
          assetCode: z.string().trim().min(2).max(64),
          notes: z.union([z.string().trim().max(500), z.null()]).optional(),
        })
        .parse(req.body);
      const item = await equipment.createItem(current.user, body);
      res.status(201).json({ item });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /equipment/assign:
   *   post:
   *     tags: [المعدات]
   *     summary: إسناد قطعة لموظف أو كابتن
   *     security: [{ bearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [itemId, holderUserId]
   *             properties:
   *               itemId: { type: string, format: uuid }
   *               holderUserId: { type: string, format: uuid }
   *               notes: { type: string, nullable: true }
   *     responses:
   *       "201":
   *         description: الإسناد
   *       "400":
   *         description: بيانات غير صالحة
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   *       "409":
   *         description: القطعة مسندة أو متقاعدة
   */
  router.post("/assign", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "equipment.assign");
      const body = z
        .object({
          itemId: z.string().regex(UUID),
          holderUserId: z.string().regex(UUID),
          notes: z.union([z.string().trim().max(500), z.null()]).optional(),
        })
        .parse(req.body);
      const assignment = await equipment.assign(current.user, body);
      res.status(201).json({ assignment });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /equipment/issue-label:
   *   post:
   *     tags: [المعدات]
   *     summary: إسناد عتاد بوصف نصي حر
   *     description: يكتب المستخدم وصفًا مثل حقيبة أو لباس دون اختيار من المخزون.
   *     security: [{ bearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [holderUserId, label]
   *             properties:
   *               holderUserId: { type: string, format: uuid }
   *               label: { type: string, minLength: 1, maxLength: 80 }
   *               notes: { type: string, nullable: true }
   *     responses:
   *       "201":
   *         description: الإسناد
   *       "400":
   *         description: بيانات غير صالحة
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   */
  router.post("/issue-label", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "equipment.assign");
      const body = z
        .object({
          holderUserId: z.string().regex(UUID),
          label: z.string().trim().min(1).max(80),
          notes: z.union([z.string().trim().max(500), z.null()]).optional(),
        })
        .parse(req.body);
      const assignment = await equipment.issueByLabel(current.user, body);
      res.status(201).json({ assignment });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /equipment/assignments/{assignmentId}/return:
   *   post:
   *     tags: [المعدات]
   *     summary: إرجاع قطعة للشركة
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: assignmentId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [condition]
   *             properties:
   *               condition:
   *                 type: string
   *                 enum: [GOOD, FAIR, DAMAGED, LOST, RETIRED]
   *               notes: { type: string, nullable: true }
   *     responses:
   *       "200":
   *         description: الإرجاع
   *       "400":
   *         description: بيانات غير صالحة
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   *       "409":
   *         description: لا يوجد إسناد مفتوح
   */
  router.post("/assignments/:assignmentId/return", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "equipment.return");
      const assignmentId = z
        .string()
        .regex(UUID)
        .parse(
          Array.isArray(req.params.assignmentId)
            ? req.params.assignmentId[0]
            : req.params.assignmentId,
        );
      const body = z
        .object({
          condition: z.enum(EQUIPMENT_CONDITIONS),
          notes: z.union([z.string().trim().max(500), z.null()]).optional(),
        })
        .parse(req.body);
      const assignment = await equipment.returnItem(current.user, {
        assignmentId,
        condition: body.condition,
        notes: body.notes,
      });
      res.status(200).json({ assignment });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /equipment/holders/{userId}:
   *   get:
   *     tags: [المعدات]
   *     summary: معدات بحوزة مستخدم
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: userId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       "200":
   *         description: المعدات المفتوحة
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   */
  router.get("/holders/:userId", (req, res, next) => {
    void (async () => {
      const current = await auth.authenticate(bearer(req));
      if (!current) {
        throw new HttpError(401, "unauthenticated", "يلزم تسجيل الدخول");
      }
      const userId = z
        .string()
        .regex(UUID)
        .parse(
          Array.isArray(req.params.userId) ? req.params.userId[0] : req.params.userId,
        );
      const canAll = current.user.permissions.includes("equipment.read");
      const canOwn = current.user.permissions.includes("equipment.read.own");
      if (!canAll && !(canOwn && current.user.id === userId)) {
        throw new HttpError(403, "forbidden", "ليست لديك صلاحية لهذا الإجراء");
      }
      const items = await equipment.listHeldByUser(userId);
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ equipment: items });
    })().catch((error: unknown) => fail(error, next));
  });

  return router;
}
