import fs from "node:fs";
import path from "node:path";
import type { PermissionKey } from "@delivery/shared";
import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { z, ZodError } from "zod";
import type { AuthPrincipal, AuthService } from "../auth/service.js";
import type { PrismaClient } from "../generated/prisma/index.js";
import { HttpError } from "../middleware/error-handler.js";
import { getAppUpdatePolicy, type ReleasePlatform } from "./policy.js";
import {
  deleteAppRelease,
  listAppReleases,
  saveUploadedAppRelease,
  setMinVersion,
} from "./service.js";
import {
  appReleaseUpload,
  deleteAppReleaseFile,
  mimeForAppRelease,
  readVersionFromPackageFile,
  safeAppReleasePath,
} from "./storage.js";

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

export function apiBaseFromRequest(req: Request): string {
  const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const proto = forwardedProto || req.protocol;
  const host = forwardedHost || req.get("host") || "localhost:4000";
  return `${proto}://${host}`;
}

function fail(error: unknown, next: NextFunction): void {
  if (error instanceof ZodError) {
    next(new HttpError(400, "validation_error", "تحقق من البيانات المدخلة"));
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

function upload(req: Request, res: Response, next: NextFunction): void {
  appReleaseUpload.single("file")(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    const message =
      error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
        ? "حجم الملف أكبر من المسموح (حتى 300 ميغابايت)"
        : error instanceof Error
          ? error.message
          : "تعذر رفع ملف التطبيق";
    next(new HttpError(400, "validation_error", message));
  });
}

const minSchema = z.object({
  minVersion: z.string().trim().min(1).max(32),
});

export function appReleasePublicRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get("/app-config", (req, res, next) => {
    void (async () => {
      const policy = await getAppUpdatePolicy(prisma);
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ policy });
    })().catch(next);
  });

  router.get("/app-releases/:filename", (req, res, next) => {
    void (async () => {
      const filename = path.basename(String(req.params.filename ?? ""));
      const filePath = safeAppReleasePath(filename);
      if (!filePath || !fs.existsSync(filePath)) {
        throw new HttpError(404, "not_found", "ملف التحديث غير موجود");
      }
      res.setHeader("Content-Type", mimeForAppRelease(filename));
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.sendFile(filePath);
    })().catch(next);
  });

  return router;
}

export function appReleaseAdminRouter(
  auth: AuthService,
  prisma: PrismaClient,
): Router {
  const router = Router();

  router.get("/app-releases", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "settings.read");
      const platformRaw =
        typeof req.query.platform === "string" ? req.query.platform : "";
      const platform =
        platformRaw === "android" || platformRaw === "ios"
          ? (platformRaw as ReleasePlatform)
          : undefined;
      const [releases, policy] = await Promise.all([
        listAppReleases(prisma, apiBaseFromRequest(req), platform),
        getAppUpdatePolicy(prisma),
      ]);
      res.setHeader("cache-control", "no-store");
      res.status(200).json({ releases, policy });
    })().catch((error: unknown) => fail(error, next));
  });

  router.patch("/app-version", (req, res, next) => {
    void (async () => {
      const current = await requirePermission(auth, req, "settings.manage");
      const body = minSchema.parse(req.body);
      const policy = await setMinVersion(prisma, body.minVersion, current.user.id);
      res.status(200).json({
        policy: {
          minVersion: policy.minVersion,
          androidUrl: policy.androidUrl,
          iosUrl: policy.iosUrl,
        },
      });
    })().catch((error: unknown) => fail(error, next));
  });

  router.post("/app-releases", upload, (req, res, next) => {
    let stored = false;
    void (async () => {
      const current = await requirePermission(auth, req, "settings.manage");
      const platformRaw =
        typeof req.body?.platform === "string" ? req.body.platform.trim() : "";
      const versionRaw =
        typeof req.body?.version === "string" ? req.body.version.trim() : "";
      const notes = typeof req.body?.notes === "string" ? req.body.notes : "";
      const requireUpdate =
        req.body?.requireUpdate === true ||
        req.body?.requireUpdate === "true" ||
        req.body?.requireUpdate === "1";
      if (platformRaw !== "android" && platformRaw !== "ios") {
        throw new HttpError(400, "validation_error", "حدّد المنصة: android أو ios");
      }
      if (!req.file?.filename) {
        throw new HttpError(400, "validation_error", "لم يُرفَع ملف التطبيق");
      }
      const ext = path.extname(req.file.filename).toLowerCase();
      if (platformRaw === "android" && ext !== ".apk") {
        deleteAppReleaseFile(req.file.filename);
        throw new HttpError(400, "validation_error", "ملف أندرويد يجب أن يكون بصيغة .apk");
      }
      if (platformRaw === "ios" && ext !== ".ipa") {
        deleteAppReleaseFile(req.file.filename);
        throw new HttpError(400, "validation_error", "ملف آيفون يجب أن يكون بصيغة .ipa");
      }
      const filePath = path.join(req.file.destination, req.file.filename);
      const packageVersion = await readVersionFromPackageFile(filePath);
      const version = packageVersion || versionRaw;
      if (!version) {
        deleteAppReleaseFile(req.file.filename);
        throw new HttpError(
          400,
          "validation_error",
          "تعذر قراءة رقم الإصدار من الملف. أدخل الرقم يدويًا.",
        );
      }
      const saved = await saveUploadedAppRelease(prisma, {
        platform: platformRaw,
        version,
        notes,
        filename: req.file.filename,
        fileSize: req.file.size,
        apiBase: apiBaseFromRequest(req),
        createdById: current.user.id,
        requireUpdate,
      });
      stored = true;
      res.status(201).json({
        ...saved,
        versionFromPackage: Boolean(packageVersion),
      });
    })().catch((error: unknown) => {
      if (!stored && req.file?.filename) {
        try {
          deleteAppReleaseFile(req.file.filename);
        } catch {
          // ignore
        }
      }
      fail(error, next);
    });
  });

  router.delete("/app-releases/:id", (req, res, next) => {
    void (async () => {
      await requirePermission(auth, req, "settings.manage");
      const id = String(req.params.id ?? "");
      const result = await deleteAppRelease(prisma, id, apiBaseFromRequest(req));
      res.status(200).json(result);
    })().catch((error: unknown) => fail(error, next));
  });

  return router;
}
