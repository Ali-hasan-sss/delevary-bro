import {
  CUSTOMER_LIST_FILTERS,
  type CustomerListFilter,
  type PermissionKey,
} from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import { readPage, readText } from "../lib/page.js";
import { HttpError } from "../middleware/error-handler.js";
import {
  CustomerError,
  customerStatus,
  type CustomersService,
} from "./service.js";

function readCustomerFilter(query: Request["query"]): CustomerListFilter {
  const raw = readText(query, "filter");
  return (CUSTOMER_LIST_FILTERS as readonly string[]).includes(raw)
    ? (raw as CustomerListFilter)
    : "all";
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const addressBody = z.object({
  label: z.string().trim().max(80).nullable().optional(),
  areaLabel: z.string().trim().max(160).nullable().optional(),
  addressLine: z.string().trim().max(500).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  isDefault: z.boolean().optional(),
});

const phoneBody = z.object({
  phone: z.string().trim().min(8).max(32),
  label: z.string().trim().max(80).nullable().optional(),
  isPrimary: z.boolean().optional(),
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

function idOf(req: Request, key: string): string {
  const raw = req.params[key];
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
  if (error instanceof CustomerError) {
    next(new HttpError(customerStatus(error.code), error.code, error.message));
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

async function requireCustomerRead(
  auth: AuthService,
  req: Request,
): Promise<AuthPrincipal> {
  const current = await auth.authenticate(bearer(req));
  if (!current) {
    throw new HttpError(401, "unauthenticated", "يلزم تسجيل الدخول");
  }
  if (
    !current.user.permissions.includes("customers.read") &&
    !current.user.permissions.includes("orders.create")
  ) {
    throw new HttpError(403, "forbidden", "ليست لديك صلاحية لهذا الإجراء");
  }
  return current;
}

export function customersRouter(
  auth: AuthService,
  customers: CustomersService,
): Router {
  const router = Router();

  router.get("/", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "customers.read");
      const page = readPage(req.query);
      const listed = await customers.list(current.user, {
        ...page,
        q: readText(req.query, "q"),
        filter: readCustomerFilter(req.query),
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  router.get("/lookup", (req, res, next) => {
    void (async () => {
      const current = await requireCustomerRead(auth, req);
      const phone = readText(req.query, "phone");
      const found = await customers.lookupByPhone(current.user, phone);
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ customer: found });
    })().catch((error: unknown) => fail(error, next));
  });

  router.get("/search", (req, res, next) => {
    void (async () => {
      const current = await requireCustomerRead(auth, req);
      const q = readText(req.query, "q");
      const hits = await customers.searchByName(current.user, q);
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ customers: hits });
    })().catch((error: unknown) => fail(error, next));
  });

  router.get("/phone-suggest", (req, res, next) => {
    void (async () => {
      const current = await requireCustomerRead(auth, req);
      const phone = readText(req.query, "phone");
      const hits = await customers.suggestByPhone(current.user, phone);
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ customers: hits });
    })().catch((error: unknown) => fail(error, next));
  });

  router.get("/:customerId/orders", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "customers.read");
      const page = readPage(req.query);
      const listed = await customers.listOrders(
        current.user,
        idOf(req, "customerId"),
        page,
      );
      res.setHeader("cache-control", "no-store");
      res.status(200).json(listed);
    })().catch((error: unknown) => fail(error, next));
  });

  router.get("/:customerId", (req, res, next) => {
    void (async () => {
      const current = await requireCustomerRead(auth, req);
      const detail = await customers.get(current.user, idOf(req, "customerId"));
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ customer: detail });
    })().catch((error: unknown) => fail(error, next));
  });

  router.post("/", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "customers.manage");
      const body = z
        .object({
          name: z.string().trim().max(160).nullable().optional(),
          phone: z.string().trim().min(8).max(32),
          notes: z.string().trim().max(1000).nullable().optional(),
          address: addressBody.nullable().optional(),
        })
        .parse(req.body);
      const customer = await customers.create(current.user, body);
      res.status(201).json({ customer });
    })().catch((error: unknown) => fail(error, next));
  });

  router.patch("/:customerId", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "customers.manage");
      const body = z
        .object({
          name: z.string().trim().max(160).nullable().optional(),
          notes: z.string().trim().max(1000).nullable().optional(),
        })
        .parse(req.body);
      const customer = await customers.update(
        current.user,
        idOf(req, "customerId"),
        body,
      );
      res.status(200).json({ customer });
    })().catch((error: unknown) => fail(error, next));
  });

  router.delete("/:customerId", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "customers.manage");
      await customers.remove(current.user, idOf(req, "customerId"));
      res.status(204).send();
    })().catch((error: unknown) => fail(error, next));
  });

  router.post("/:customerId/phones", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "customers.manage");
      const body = phoneBody.parse(req.body);
      const customer = await customers.addPhone(
        current.user,
        idOf(req, "customerId"),
        body,
      );
      res.status(201).json({ customer });
    })().catch((error: unknown) => fail(error, next));
  });

  router.patch("/:customerId/phones/:phoneId", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "customers.manage");
      const body = z
        .object({
          phone: z.string().trim().min(8).max(32).optional(),
          label: z.string().trim().max(80).nullable().optional(),
          isPrimary: z.boolean().optional(),
        })
        .parse(req.body);
      const customer = await customers.updatePhone(
        current.user,
        idOf(req, "customerId"),
        idOf(req, "phoneId"),
        body,
      );
      res.status(200).json({ customer });
    })().catch((error: unknown) => fail(error, next));
  });

  router.delete("/:customerId/phones/:phoneId", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "customers.manage");
      const customer = await customers.removePhone(
        current.user,
        idOf(req, "customerId"),
        idOf(req, "phoneId"),
      );
      res.status(200).json({ customer });
    })().catch((error: unknown) => fail(error, next));
  });

  router.post("/:customerId/addresses", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "customers.manage");
      const body = addressBody.parse(req.body);
      const customer = await customers.addAddress(
        current.user,
        idOf(req, "customerId"),
        body,
      );
      res.status(201).json({ customer });
    })().catch((error: unknown) => fail(error, next));
  });

  router.patch("/:customerId/addresses/:addressId", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "customers.manage");
      const body = addressBody.parse(req.body);
      const customer = await customers.updateAddress(
        current.user,
        idOf(req, "customerId"),
        idOf(req, "addressId"),
        body,
      );
      res.status(200).json({ customer });
    })().catch((error: unknown) => fail(error, next));
  });

  router.delete("/:customerId/addresses/:addressId", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "customers.manage");
      const customer = await customers.removeAddress(
        current.user,
        idOf(req, "customerId"),
        idOf(req, "addressId"),
      );
      res.status(200).json({ customer });
    })().catch((error: unknown) => fail(error, next));
  });

  return router;
}
