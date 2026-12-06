import { Router } from "express";
import type { NextFunction, Request } from "express";
import { z, ZodError } from "zod";
import type { PrismaClient } from "../generated/prisma/index.js";
import type { AuthService } from "../auth/service.js";
import { HttpError } from "../middleware/error-handler.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const tokenSchema = z.object({
  token: z
    .string()
    .trim()
    .min(20)
    .max(200)
    .regex(/^(ExponentPushToken|ExpoPushToken)\[.+\]$/),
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
  next(error);
}

export function notificationsRouter(
  auth: AuthService,
  prisma: PrismaClient,
): Router {
  const router = Router();

  router.post("/token", (req, res, next) => {
    void (async () => {
      const current = await auth.authenticate(bearer(req));
      if (!current) {
        throw new HttpError(401, "unauthenticated", "يلزم تسجيل الدخول");
      }
      const input = tokenSchema.parse(req.body);
      await prisma.expoPushToken.upsert({
        where: { token: input.token },
        create: { userId: current.user.id, token: input.token },
        update: { userId: current.user.id },
      });
      res.status(204).end();
    })().catch((error: unknown) => fail(error, next));
  });

  router.get("/purchase-notices", (req, res, next) => {
    void (async () => {
      const current = await auth.authenticate(bearer(req));
      if (!current) {
        throw new HttpError(401, "unauthenticated", "يلزم تسجيل الدخول");
      }
      const profile = await prisma.captainProfile.findUnique({
        where: { userId: current.user.id },
        select: { id: true },
      });
      if (!profile) {
        res.status(200).json({ notices: [] });
        return;
      }
      const rows = await prisma.captainPurchaseNotice.findMany({
        where: { captainId: profile.id, seenAt: null },
        include: {
          order: { select: { code: true, customerName: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 20,
      });
      res.setHeader("cache-control", "no-store");
      res.status(200).json({
        notices: rows.map((row) => ({
          orderId: row.orderId,
          code: row.order.code,
          customerName: row.order.customerName,
        })),
      });
    })().catch((error: unknown) => fail(error, next));
  });

  router.post("/purchase-notices/:orderId/seen", (req, res, next) => {
    void (async () => {
      const current = await auth.authenticate(bearer(req));
      if (!current) {
        throw new HttpError(401, "unauthenticated", "يلزم تسجيل الدخول");
      }
      const orderId = z
        .string()
        .regex(UUID)
        .parse(
          Array.isArray(req.params.orderId)
            ? req.params.orderId[0]
            : req.params.orderId,
        );
      const profile = await prisma.captainProfile.findUnique({
        where: { userId: current.user.id },
        select: { id: true },
      });
      if (!profile) {
        throw new HttpError(403, "forbidden", "هذا الإجراء للكابتن");
      }
      await prisma.captainPurchaseNotice.updateMany({
        where: { orderId, captainId: profile.id, seenAt: null },
        data: { seenAt: new Date() },
      });
      res.status(204).end();
    })().catch((error: unknown) => fail(error, next));
  });

  return router;
}
