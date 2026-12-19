import type { PermissionKey } from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import { readPage, readText } from "../lib/page.js";
import { HttpError } from "../middleware/error-handler.js";
import {
  StoreError,
  storeStatus,
  type StoresService,
} from "./service.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const bodySchema = z.object({
  name: z.string().trim().min(1).max(160),
  kind: z.string().trim().min(1).max(32),
  addressLine: z.string().trim().min(1).max(500),
  phone: z.string().trim().max(32).nullable().optional(),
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
  if (error instanceof StoreError) {
    next(new HttpError(storeStatus(error.code), error.code, error.message));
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

function idOf(req: Request): string {
  const raw = req.params.storeId;
  return z
    .string()
    .regex(UUID)
    .parse(Array.isArray(raw) ? raw[0] : raw);
}

export function storesRouter(auth: AuthService, stores: StoresService): Router {
  const router = Router();

  router.get("/", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "stores.read");
      const page = readPage(req.query);
      const listed = await stores.list({
        ...page,
        q: readText(req.query, "q"),
        kind: readText(req.query, "kind"),
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  router.post("/", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "stores.manage");
      const body = bodySchema.parse(req.body);
      const store = await stores.create(current.user.id, body);
      res.status(201).json({ store });
    })().catch((error: unknown) => fail(error, next));
  });

  router.patch("/:storeId", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "stores.manage");
      const body = bodySchema.parse(req.body);
      const store = await stores.update(idOf(req), body);
      res.status(200).json({ store });
    })().catch((error: unknown) => fail(error, next));
  });

  router.delete("/:storeId", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "stores.manage");
      await stores.remove(idOf(req));
      res.status(204).send();
    })().catch((error: unknown) => fail(error, next));
  });

  return router;
}
