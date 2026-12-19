import cors from "cors";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import swaggerUi from "swagger-ui-express";
import { authRouter } from "./auth/routes.js";
import type { AuthService } from "./auth/service.js";
import { captainsRouter } from "./captains/routes.js";
import type { CaptainsService } from "./captains/service.js";
import { collectionsRouter } from "./collections/routes.js";
import type { CollectionsService } from "./collections/service.js";
import { customersRouter } from "./customers/routes.js";
import type { CustomersService } from "./customers/service.js";
import { custodyRouter } from "./custody/routes.js";
import type { CustodyService } from "./custody/service.js";
import { equipmentRouter } from "./equipment/routes.js";
import type { EquipmentService } from "./equipment/service.js";
import { financeRouter } from "./finance/routes.js";
import type { FinanceService } from "./finance/service.js";
import { ordersRouter } from "./orders/routes.js";
import type { OrdersService } from "./orders/service.js";
import { settingsRouter } from "./settings/routes.js";
import type { SettingsService } from "./settings/service.js";
import { staffRouter } from "./staff/routes.js";
import { storesRouter } from "./stores/routes.js";
import type { StoresService } from "./stores/service.js";
import type { StaffService } from "./staff/service.js";
import { errorHandler } from "./middleware/error-handler.js";
import { requestId } from "./middleware/request-id.js";
import { createOpenApiSpec } from "./openapi.js";
import { mapsRouter } from "./maps/routes.js";
import { notificationsRouter } from "./notifications/routes.js";
import { healthRouter } from "./routes/health.js";
import { mobileAppVersionGuard } from "./releases/guard.js";
import {
  appReleaseAdminRouter,
  appReleasePublicRouter,
} from "./releases/routes.js";

export type AppOptions = {
  logger: Logger;
  checkDatabase: () => Promise<void>;
  corsOrigins?: string[];
  exposeTestRoutes?: boolean;
  auth?: AuthService;
  staff?: StaffService;
  captains?: CaptainsService;
  settings?: SettingsService;
  orders?: OrdersService;
  custody?: CustodyService;
  collections?: CollectionsService;
  equipment?: EquipmentService;
  finance?: FinanceService;
  customers?: CustomersService;
  stores?: StoresService;
  prisma?: import("./generated/prisma/index.js").PrismaClient;
};

export function createApp(options: AppOptions): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: options.corsOrigins ?? ["http://localhost:3000"],
    }),
  );
  app.use((req, res, next) => {
    const receipt = req.method === "POST" && /\/receipt$/.test(req.path);
    express.json({ limit: receipt ? "8mb" : "1mb" })(req, res, next);
  });
  app.use(requestId);
  app.use((req: Request, res: Response, next: NextFunction) => {
    const started = process.hrtime.bigint();
    res.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - started) / 1_000_000;
      options.logger.info(
        {
          requestId: req.id,
          method: req.method,
          path: req.originalUrl.split("?")[0],
          status: res.statusCode,
          durationMs: Math.round(durationMs),
        },
        "request",
      );
    });
    next();
  });
  const openApiSpec = createOpenApiSpec();
  app.get("/docs/openapi.json", (_req, res) => {
    res.json(openApiSpec);
  });
  app.use("/docs", (_req, res, next) => {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    );
    next();
  });
  app.use(
    "/docs",
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, { customSiteTitle: "DELIVERY BRO API" }),
  );
  app.use(healthRouter(options.checkDatabase));
  if (options.prisma) {
    app.use(mobileAppVersionGuard(options.prisma));
    app.use(appReleasePublicRouter(options.prisma));
  }
  app.use(mapsRouter());
  if (options.auth) {
    app.use("/auth", authRouter(options.auth));
  }
  if (options.auth && options.staff) {
    app.use("/staff", staffRouter(options.auth, options.staff));
  }
  if (options.auth && options.captains) {
    app.use("/captains", captainsRouter(options.auth, options.captains));
  }
  if (options.auth && options.settings) {
    app.use("/settings", settingsRouter(options.auth, options.settings));
    if (options.prisma) {
      app.use(
        "/settings",
        appReleaseAdminRouter(options.auth, options.prisma),
      );
    }
  }
  if (options.auth && options.orders) {
    app.use("/orders", ordersRouter(options.auth, options.orders));
  }
  if (options.auth && options.custody) {
    app.use("/custody", custodyRouter(options.auth, options.custody));
  }
  if (options.auth && options.collections) {
    app.use(
      "/collections",
      collectionsRouter(options.auth, options.collections),
    );
  }
  if (options.auth && options.equipment) {
    app.use("/equipment", equipmentRouter(options.auth, options.equipment));
  }
  if (options.auth && options.finance) {
    app.use("/finance", financeRouter(options.auth, options.finance));
  }
  if (options.auth && options.customers) {
    app.use("/customers", customersRouter(options.auth, options.customers));
  }
  if (options.auth && options.stores) {
    app.use("/stores", storesRouter(options.auth, options.stores));
  }
  if (options.auth && options.prisma) {
    app.use("/notifications", notificationsRouter(options.auth, options.prisma));
  }
  if (options.exposeTestRoutes === true) {
    app.get("/__test/boom", () => {
      throw new Error("secret database password=hunter2");
    });
  }
  app.use((_req, res) => {
    res.status(404).json({
      error: { code: "not_found", message: "المسار غير موجود" },
    });
  });
  app.use(errorHandler(options.logger));
  return app;
}
