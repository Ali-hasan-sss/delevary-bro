import type { PermissionKey } from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import { HttpError } from "../middleware/error-handler.js";
import {
  CollectionError,
  collectionStatus,
  type CollectionsService,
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
  if (error instanceof CollectionError) {
    next(
      new HttpError(collectionStatus(error.code), error.code, error.message),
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

export function collectionsRouter(
  auth: AuthService,
  collections: CollectionsService,
): Router {
  const router = Router();

  router.post("/orders/:orderId", (req, res, next) => {
    void (async () => {
      const principal = await requirePermission(
        auth,
        req,
        "collections.submit",
      );
      const orderId = z.string().regex(UUID).parse(req.params.orderId);
      const body = z
        .object({
          amount: z.string().trim().regex(/^(0|[1-9]\d*)$/),
          idempotencyKey: z.string().trim().min(8).max(128).optional(),
        })
        .parse(req.body);
      const collection = await collections.submit(
        principal.user,
        orderId,
        body.amount,
        body.idempotencyKey,
      );
      res.status(201).json({ collection });
    })().catch((error) => fail(error, next));
  });

  router.post("/:collectionId/verify", (req, res, next) => {
    void (async () => {
      const principal = await requirePermission(
        auth,
        req,
        "collections.verify",
      );
      const collectionId = z.string().regex(UUID).parse(req.params.collectionId);
      const collection = await collections.verify(
        principal.user,
        collectionId,
      );
      res.json({ collection });
    })().catch((error) => fail(error, next));
  });

  return router;
}
