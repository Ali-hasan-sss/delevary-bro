import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";

export type SocketIdentity = {
  userId: string;
  sessionId: string;
  rooms?: readonly string[];
};

export function attachRealtime(
  server: HttpServer,
  origins: string[],
  authenticate: (token: string | undefined) => Promise<SocketIdentity | null>,
  allowAppVersion?: (version: string | undefined, userAgent: string) => Promise<boolean>,
): Server {
  const io = new Server(server, {
    cors: { origin: origins },
  });
  io.use((socket, next) => {
    void (async () => {
      const raw = socket.handshake.auth;
      const token =
        raw &&
        typeof raw === "object" &&
        "token" in raw &&
        typeof raw.token === "string"
          ? raw.token
          : undefined;
      const identity = await authenticate(token);
      if (!identity) {
        next(new Error("unauthorized"));
        return;
      }
      if (allowAppVersion) {
        const versionRaw =
          raw &&
          typeof raw === "object" &&
          "appVersion" in raw &&
          typeof raw.appVersion === "string"
            ? raw.appVersion
            : undefined;
        const userAgent = socket.handshake.headers["user-agent"] ?? "";
        const allowed = await allowAppVersion(versionRaw, userAgent);
        if (!allowed) {
          next(new Error("app_update_required"));
          return;
        }
      }
      socket.data.userId = identity.userId;
      socket.data.sessionId = identity.sessionId;
      socket.data.rooms = identity.rooms ?? [`user:${identity.userId}`];
      next();
    })().catch(() => {
      next(new Error("unauthorized"));
    });
  });
  io.on("connection", (socket) => {
    const rooms = socket.data.rooms;
    if (Array.isArray(rooms)) {
      for (const room of rooms) {
        if (typeof room === "string" && room.length > 0 && room.length <= 80) {
          void socket.join(room);
        }
      }
    }
    socket.on("join", () => {
      // Client-supplied room names are ignored.
    });
  });
  return io;
}

export function disconnectSessions(
  io: Server,
  sessionIds: readonly string[],
): void {
  const revoked = new Set(sessionIds);
  for (const socket of io.sockets.sockets.values()) {
    const sessionId = socket.data.sessionId;
    if (typeof sessionId === "string" && revoked.has(sessionId)) {
      socket.emit("session.revoked", { reason: "revoked" });
      socket.disconnect(true);
    }
  }
}
