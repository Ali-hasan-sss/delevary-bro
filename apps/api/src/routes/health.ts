import { Router } from "express";

export function healthRouter(checkDatabase: () => Promise<void>): Router {
  const router = Router();
  /**
   * @openapi
   * /health:
   *   get:
   *     tags: [الصحة]
   *     summary: فحص جاهزية الخدمة وقاعدة البيانات
   *     responses:
   *       "200":
   *         description: الخدمة وقاعدة البيانات متاحتان
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [status, service, database, time]
   *               properties:
   *                 status: { type: string, enum: [ok] }
   *                 service: { type: string, enum: [api] }
   *                 database: { type: string, enum: [up] }
   *                 time: { type: string, format: date-time }
   *       "503":
   *         description: الخدمة تعمل وقاعدة البيانات لا تستجيب. لا تُعاد رسالة محرك قاعدة البيانات.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required: [status, service, database, time]
   *               properties:
   *                 status: { type: string, enum: [degraded] }
   *                 service: { type: string, enum: [api] }
   *                 database: { type: string, enum: [down] }
   *                 time: { type: string, format: date-time }
   */
  router.get("/health", async (_req, res) => {
    try {
      await checkDatabase();
      res.status(200).json({
        status: "ok",
        service: "api",
        database: "up",
        time: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: "degraded",
        service: "api",
        database: "down",
        time: new Date().toISOString(),
      });
    }
  });
  return router;
}
