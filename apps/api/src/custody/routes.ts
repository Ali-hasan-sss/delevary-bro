import type { PermissionKey } from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import { HttpError } from "../middleware/error-handler.js";
import {
  CustodyError,
  custodyStatus,
  type CustodyService,
} from "./service.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const amountSchema = z.object({
  amount: z.string().trim().regex(/^[1-9]\d*$/),
  note: z
    .union([z.string().trim().max(500), z.null()])
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null)),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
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

function fail(error: unknown, next: NextFunction): void {
  if (error instanceof ZodError) {
    next(new HttpError(400, "validation_error", "تحقق من البيانات المدخلة"));
    return;
  }
  if (error instanceof CustodyError) {
    next(new HttpError(custodyStatus(error.code), error.code, error.message));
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

async function requireAny(
  auth: AuthService,
  req: Request,
  permissions: readonly PermissionKey[],
): Promise<AuthPrincipal> {
  const current = await auth.authenticate(bearer(req));
  if (!current) {
    throw new HttpError(401, "unauthenticated", "يلزم تسجيل الدخول");
  }
  if (!permissions.some((key) => current.user.permissions.includes(key))) {
    throw new HttpError(403, "forbidden", "ليست لديك صلاحية لهذا الإجراء");
  }
  return current;
}

export function custodyRouter(
  auth: AuthService,
  custody: CustodyService,
): Router {
  const router = Router();

  router.get("/me", (req, res, next) => {
    void (async () => {
      const principal = await requireAny(auth, req, [
        "custody.read.own",
        "custody.read.all",
      ]);
      const day =
        typeof req.query.date === "string" && req.query.date.length > 0
          ? req.query.date
          : undefined;
      const body = await custody.getOwn(principal.user, day);
      res.json(body);
    })().catch((error) => fail(error, next));
  });

  router.get("/captains/:captainId", (req, res, next) => {
    void (async () => {
      const principal = await requireAny(auth, req, [
        "custody.read.all",
        "custody.read.own",
      ]);
      const captainId = z.string().regex(UUID).parse(req.params.captainId);
      const day =
        typeof req.query.date === "string" && req.query.date.length > 0
          ? req.query.date
          : undefined;
      const body = await custody.getForCaptain(principal.user, captainId, day);
      res.json(body);
    })().catch((error) => fail(error, next));
  });

  router.post("/captains/:captainId/issue", (req, res, next) => {
    void (async () => {
      const principal = await requirePermission(auth, req, "custody.issue");
      const captainId = z.string().regex(UUID).parse(req.params.captainId);
      const body = amountSchema.parse(req.body);
      const result = await custody.issue(
        principal.user,
        captainId,
        body.amount,
        body.idempotencyKey,
        body.note,
      );
      res.status(201).json(result);
    })().catch((error) => fail(error, next));
  });

  router.post("/return", (req, res, next) => {
    void (async () => {
      const principal = await requireAny(auth, req, [
        "custody.return",
        "custody.issue",
      ]);
      const body = amountSchema
        .extend({
          captainId: z.string().regex(UUID).optional(),
        })
        .parse(req.body);
      const result = await custody.returnCash(
        principal.user,
        body.amount,
        body.captainId,
        body.idempotencyKey,
        body.note,
      );
      res.status(201).json(result);
    })().catch((error) => fail(error, next));
  });

  /**
   * @openapi
   * /custody/movements/{movementId}:
   *   delete:
   *     tags: [العهدة]
   *     summary: حذف بند عهدة يدوي بعكس محاسبي
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: movementId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       "200":
   *         description: الرصيد والحركات بعد العكس
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   *       "409":
   *         description: البند محذوف أو غير قابل للحذف
   */
  router.delete("/movements/:movementId", (req, res, next) => {
    void (async () => {
      const principal = await requireAny(auth, req, [
        "custody.issue",
        "custody.return",
      ]);
      const movementId = z.string().regex(UUID).parse(req.params.movementId);
      const result = await custody.reverseManual(principal.user, movementId);
      res.status(200).json(result);
    })().catch((error) => fail(error, next));
  });

  /**
   * @openapi
   * /custody/movements/{movementId}:
   *   patch:
   *     tags: [العهدة]
   *     summary: تعديل بند عهدة يدوي (عكس ثم إعادة تسجيل)
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: movementId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [amount]
   *             properties:
   *               amount: { type: string }
   *               note: { type: string, nullable: true }
   *     responses:
   *       "200":
   *         description: الرصيد والحركات بعد التعديل
   *       "400":
   *         description: بيانات غير صالحة
   *       "401":
   *         description: يلزم تسجيل الدخول
   *       "403":
   *         description: الصلاحية غير متوفرة
   */
  router.patch("/movements/:movementId", (req, res, next) => {
    void (async () => {
      const principal = await requireAny(auth, req, [
        "custody.issue",
        "custody.return",
      ]);
      const movementId = z.string().regex(UUID).parse(req.params.movementId);
      const body = amountSchema
        .omit({ idempotencyKey: true })
        .parse(req.body);
      const result = await custody.replaceManual(
        principal.user,
        movementId,
        body.amount,
        body.note,
      );
      res.status(200).json(result);
    })().catch((error) => fail(error, next));
  });

  return router;
}
