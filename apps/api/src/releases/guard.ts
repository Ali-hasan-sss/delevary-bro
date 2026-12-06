import type { NextFunction, Request, Response } from "express";
import type { PrismaClient } from "../generated/prisma/index.js";
import {
  allowMobileClient,
  APP_UPDATE_REQUIRED_MESSAGE,
} from "./policy.js";

function headerValue(req: Request, name: string): string {
  const raw = req.headers[name];
  if (Array.isArray(raw)) {
    return raw[0]?.trim() ?? "";
  }
  return typeof raw === "string" ? raw.trim() : "";
}

function requestPath(req: Request): string {
  return (req.originalUrl || req.path || "").split("?")[0] ?? "/";
}

function isExempt(path: string, method: string): boolean {
  if (method === "OPTIONS") {
    return true;
  }
  if (path === "/app-config" || path === "/health") {
    return true;
  }
  if (path.startsWith("/app-releases/") && method === "GET") {
    return true;
  }
  return false;
}

export function mobileAppVersionGuard(prisma: PrismaClient) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const path = requestPath(req);
    if (isExempt(path, req.method)) {
      next();
      return;
    }
    const version = headerValue(req, "x-app-version");
    const userAgent = headerValue(req, "user-agent");
    void allowMobileClient(prisma, version, userAgent)
      .then((allowed) => {
        if (allowed) {
          next();
          return;
        }
        res.status(426).json({
          error: {
            code: "app_update_required",
            message: APP_UPDATE_REQUIRED_MESSAGE,
          },
        });
      })
      .catch(() => {
        next();
      });
  };
}
