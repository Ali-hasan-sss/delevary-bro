import type { PermissionKey } from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import { HttpError } from "../middleware/error-handler.js";
import {
  FinanceError,
  financeStatus,
  type FinanceService,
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
  if (error instanceof FinanceError) {
    next(new HttpError(financeStatus(error.code), error.code, error.message));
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

function readPage(query: Request["query"]): { page: number; pageSize: number } {
  const page = Number(Array.isArray(query.page) ? query.page[0] : query.page);
  const pageSize = Number(
    Array.isArray(query.pageSize) ? query.pageSize[0] : query.pageSize,
  );
  return {
    page: Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1,
    pageSize:
      Number.isFinite(pageSize) && pageSize >= 1
        ? Math.min(100, Math.floor(pageSize))
        : 20,
  };
}

function readText(query: Request["query"], key: string): string {
  const raw = query[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" ? value.trim() : "";
}

export function financeRouter(
  auth: AuthService,
  finance: FinanceService,
): Router {
  const router = Router();

  /**
   * @openapi
   * /finance/commissions:
   *   get:
   *     tags: [المالية]
   *     summary: كباتن عليهم عمولة شركة غير مسددة
   *     description: يتطلب settlements.read.all. يعرض مجموع عمولة الطلبات المكتملة غير المسددة لكل كابتن.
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
   *         description: القائمة
   */
  router.get("/dashboard", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "settlements.read.all");
      const stats = await finance.dashboard();
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ stats });
    })().catch((error: unknown) => fail(error, next));
  });

  router.get("/commissions", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "settlements.read.all");
      const listed = await finance.listCommissionDue({
        ...readPage(req.query),
        q: readText(req.query, "q"),
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /finance/commissions/{captainId}/settle:
   *   post:
   *     tags: [المالية]
   *     summary: تسديد كامل عمولة الشركة المترتبة على كابتن
   *     description: يتطلب settlements.create. يسدّد كل الطلبات المكتملة غير المسددة دفعة واحدة بلا تجزئة.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - in: path
   *         name: captainId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: false
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               idempotencyKey: { type: string, minLength: 8, maxLength: 128 }
   *     responses:
   *       "201":
   *         description: تم التسديد
   *       "409":
   *         description: لا عمولة مترتبة أو تعارض عدم تكرار
   */
  router.post("/commissions/:captainId/settle", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(
        auth,
        req,
        "settlements.create",
      );
      const captainId = z.string().regex(UUID).parse(req.params.captainId);
      const body = z
        .object({
          idempotencyKey: z.string().trim().min(8).max(128).optional(),
        })
        .parse(req.body ?? {});
      const settlement = await finance.settleCaptainCommission(
        current.user,
        captainId,
        body.idempotencyKey,
      );
      res.status(201).json({ settlement });
    })().catch((error: unknown) => fail(error, next));
  });

  /**
   * @openapi
   * /finance/fines:
   *   get:
   *     tags: [المالية]
   *     summary: سجل غرامات الكباتن
   *   post:
   *     tags: [المالية]
   *     summary: تغريم كابتن
   */
  router.get("/fines", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "settlements.read.all");
      const captainIdRaw = readText(req.query, "captainId");
      const captainId =
        captainIdRaw.length > 0
          ? z.string().regex(UUID).parse(captainIdRaw)
          : undefined;
      const openOnly = readText(req.query, "openOnly") === "1";
      const listed = await finance.listFines(current.user, {
        ...readPage(req.query),
        captainId,
        openOnly,
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  router.post("/fines", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "settlements.create");
      const body = z
        .object({
          captainId: z.string().regex(UUID),
          amount: z.string().trim().regex(/^\d+$/).min(1).max(18),
          reason: z.string().trim().min(2).max(500),
        })
        .parse(req.body);
      const fine = await finance.createFine(current.user, body);
      res.status(201).json({ fine });
    })().catch((error: unknown) => fail(error, next));
  });

  router.get("/fines/mine", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "settlements.read.own");
      const openOnly = readText(req.query, "openOnly") === "1";
      const listed = await finance.listFines(current.user, {
        ...readPage(req.query),
        openOnly,
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  return router;
}
