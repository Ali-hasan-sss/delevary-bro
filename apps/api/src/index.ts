import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import pg from "pg";
import { createAuthService } from "./auth/service.js";
import { createCaptainsService } from "./captains/service.js";
import { createCollectionsService } from "./collections/service.js";
import { createCustomersService } from "./customers/service.js";
import { createStoresService } from "./stores/service.js";
import { createCustodyService } from "./custody/service.js";
import { createEquipmentService } from "./equipment/service.js";
import { createFinanceService } from "./finance/service.js";
import { createOrdersService } from "./orders/service.js";
import { createSettingsService } from "./settings/service.js";
import { createStaffService } from "./staff/service.js";
import { loadEnv } from "./config/env.js";
import { createApp } from "./app.js";
import { checkDatabase } from "./lib/db.js";
import { createLogger } from "./lib/logger.js";
import { createPrismaClient } from "./lib/prisma.js";
import { dispatchPush } from "./notifications/dispatch.js";
import { publishOrderEvent, roomsFor } from "./realtime/orders.js";
import { allowMobileClient } from "./releases/policy.js";
import { attachRealtime, disconnectSessions } from "./realtime/socket.js";

for (const candidate of [
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env"),
]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);
const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 5 });
const prisma = createPrismaClient();
const realtime: { io?: ReturnType<typeof attachRealtime> } = {};

pool.on("error", (error: Error) => {
  logger.error({ err: error }, "database pool error");
});

function onSessionsRevoked(sessionIds: readonly string[]): void {
  if (realtime.io) {
    disconnectSessions(realtime.io, sessionIds);
  }
}

const auth = createAuthService({
  prisma,
  secret: env.AUTH_SECRET,
  accessTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
  refreshTtlSeconds: env.REFRESH_TOKEN_TTL_SECONDS,
  maxAttempts: env.LOGIN_MAX_ATTEMPTS,
  windowMs: env.LOGIN_WINDOW_SECONDS * 1000,
  onSessionsRevoked,
});
const equipment = createEquipmentService({ prisma });
const custody = createCustodyService({ prisma });
const staff = createStaffService({
  prisma,
  onSessionsRevoked,
  standingCustody: (captainId) => custody.standingBalance(captainId),
  listEquipment: (userId) => equipment.listHeldByUser(userId),
});
const captains = createCaptainsService({
  prisma,
  onSessionsRevoked,
  onLocation(pin) {
    realtime.io?.to("dispatch:operations").emit("captain.location", pin);
  },
  standingCustody: (captainId) => custody.standingBalance(captainId),
  listEquipment: (userId) => equipment.listHeldByUser(userId),
});
const settings = createSettingsService({ prisma });
const collections = createCollectionsService({
  prisma,
  recordPurchaseExpense: (input) => custody.recordPurchaseInTx(input.tx, input),
});
const orders = createOrdersService({
  prisma,
  publish(event) {
    if (realtime.io) {
      publishOrderEvent(realtime.io, event);
    }
    void dispatchPush(prisma, event).catch((error: unknown) => {
      logger.error({ err: error }, "push failed");
    });
  },
  recordPurchaseExpense: (input) => custody.recordPurchaseInTx(input.tx, input),
  reversePurchaseExpense: (input) =>
    custody.reversePurchaseInTx(input.tx, input),
});
const finance = createFinanceService({ prisma });
const customers = createCustomersService({ prisma });
const stores = createStoresService(prisma);

const app = createApp({
  logger,
  corsOrigins: env.corsOrigins,
  checkDatabase: () => checkDatabase(pool),
  auth,
  staff,
  captains,
  settings,
  orders,
  custody,
  collections,
  equipment,
  finance,
  customers,
  stores,
  prisma,
});
const server = createServer(app);
realtime.io = attachRealtime(
  server,
  env.corsOrigins,
  async (token) => {
    const principal = await auth.authenticate(token);
    if (!principal) {
      return null;
    }
    return {
      userId: principal.user.id,
      sessionId: principal.sessionId,
      rooms: await roomsFor(prisma, principal.user),
    };
  },
  (version, userAgent) => allowMobileClient(prisma, version, userAgent),
);
const io = realtime.io;

server.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "api listening");
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "shutting down");
  io.close();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await pool.end();
  await prisma.$disconnect();
}

process.on("SIGINT", () => {
  void shutdown("SIGINT").then(() => process.exit(0));
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM").then(() => process.exit(0));
});
