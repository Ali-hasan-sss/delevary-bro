import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import multer from "multer";

const require = createRequire(import.meta.url);

const UPLOAD_ROOT = path.resolve(
  process.env.APP_RELEASE_UPLOAD_DIR ??
    path.join(process.cwd(), "uploads", "app-releases"),
);
const MAX_BYTES = Number(process.env.APP_RELEASE_MAX_BYTES ?? 300 * 1024 * 1024);

if (!fs.existsSync(UPLOAD_ROOT)) {
  fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
}

function extForFile(originalName: string, mimetype: string): ".apk" | ".ipa" | null {
  const lowerName = originalName.toLowerCase();
  const mime = mimetype.toLowerCase();
  if (
    lowerName.endsWith(".apk") ||
    mime.includes("android.package") ||
    mime === "application/vnd.android.package-archive"
  ) {
    return ".apk";
  }
  if (lowerName.endsWith(".ipa")) {
    return ".ipa";
  }
  return null;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_ROOT);
  },
  filename: (_req, file, cb) => {
    const ext = extForFile(file.originalname, file.mimetype) ?? ".bin";
    cb(null, `${randomUUID()}${ext}`);
  },
});

export const appReleaseUpload = multer({
  storage,
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = extForFile(file.originalname, file.mimetype);
    if (!ext) {
      cb(new Error("نوع الملف غير مدعوم. ارفع ملف .apk لأندرويد أو .ipa لآيفون"));
      return;
    }
    cb(null, true);
  },
});

export function safeAppReleasePath(filename: string): string | null {
  const base = path.basename(filename);
  if (!base || base !== filename || base.includes("\0")) {
    return null;
  }
  const root = path.resolve(UPLOAD_ROOT);
  const full = path.resolve(root, base);
  const relative = path.relative(root, full);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }
  return full;
}

export function deleteAppReleaseFile(filename: string): void {
  const full = safeAppReleasePath(filename);
  if (!full || !fs.existsSync(full)) {
    return;
  }
  fs.unlinkSync(full);
}

export function mimeForAppRelease(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".apk") {
    return "application/vnd.android.package-archive";
  }
  return "application/octet-stream";
}

export function normalizePackageVersionHint(raw: string): string | null {
  const match = raw.trim().match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) {
    return null;
  }
  const version = `${match[1]}.${match[2] ?? "0"}.${match[3] ?? "0"}`;
  return version === "0.0.0" ? null : version;
}

export async function readVersionFromPackageFile(
  filePath: string,
): Promise<string | null> {
  try {
    const AppInfoParser = require("app-info-parser") as new (file: string) => {
      parse: () => Promise<{
        versionName?: string;
        CFBundleShortVersionString?: string;
        version?: string;
      }>;
    };
    const info = await new AppInfoParser(filePath).parse();
    const raw =
      (typeof info.versionName === "string" && info.versionName) ||
      (typeof info.CFBundleShortVersionString === "string" &&
        info.CFBundleShortVersionString) ||
      (typeof info.version === "string" && info.version) ||
      "";
    return normalizePackageVersionHint(raw);
  } catch {
    return null;
  }
}
