import type { PrismaClient } from "../generated/prisma/index.js";

const SETTINGS_ID = "default";
const VERSION_RE = /^\d+\.\d+\.\d+$/;

export const APP_UPDATE_REQUIRED_MESSAGE = "يجب تحديث التطبيق للمتابعة.";

export type ReleasePlatform = "android" | "ios";

export type AppUpdatePolicy = {
  minVersion: string;
  androidUrl: string;
  iosUrl: string;
  latestAndroidVersion: string;
  latestAndroidNotes: string;
  latestIosVersion: string;
  latestIosNotes: string;
};

export function isValidAppVersion(value: string): boolean {
  return VERSION_RE.test(value.trim());
}

function parts(value: string): number[] {
  return value.split(/[.+-]/).map((part) => {
    const n = Number.parseInt(part, 10);
    return Number.isFinite(n) ? n : 0;
  });
}

export function isAppVersionBelowMin(
  currentVersion: string,
  minVersion: string,
): boolean {
  const min = minVersion.trim();
  if (!min || min === "0.0.0") {
    return false;
  }
  const current = parts(currentVersion.trim() || "0.0.0");
  const required = parts(min);
  const len = Math.max(current.length, required.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (current[i] ?? 0) - (required[i] ?? 0);
    if (diff !== 0) {
      return diff < 0;
    }
  }
  return false;
}

export function isNativeMobileUserAgent(userAgent: string): boolean {
  const ua = userAgent.toLowerCase();
  if (!ua || ua.includes("mozilla")) {
    return false;
  }
  return (
    ua.includes("okhttp") ||
    ua.includes("expo") ||
    ua.includes("cfnetwork") ||
    ua.includes("reactnative") ||
    ua.includes("react-native") ||
    ua.includes("deliverybro")
  );
}

export async function getAppUpdatePolicy(
  prisma: PrismaClient,
): Promise<AppUpdatePolicy> {
  const row = await prisma.appVersionPolicy.upsert({
    where: { id: SETTINGS_ID },
    create: { id: SETTINGS_ID },
    update: {},
  });
  const [android, ios] = await Promise.all([
    prisma.appRelease.findFirst({
      where: { platform: "android" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { version: true, notes: true },
    }),
    prisma.appRelease.findFirst({
      where: { platform: "ios" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { version: true, notes: true },
    }),
  ]);
  return {
    minVersion: row.minVersion,
    androidUrl: row.androidUrl,
    iosUrl: row.iosUrl,
    latestAndroidVersion: android?.version ?? "",
    latestAndroidNotes: android?.notes ?? "",
    latestIosVersion: ios?.version ?? "",
    latestIosNotes: ios?.notes ?? "",
  };
}

export async function allowMobileClient(
  prisma: PrismaClient,
  version: string | undefined,
  userAgent: string,
): Promise<boolean> {
  const native = isNativeMobileUserAgent(userAgent);
  const hasVersion = Boolean(version?.trim());
  if (!native && !hasVersion) {
    return true;
  }
  try {
    const policy = await getAppUpdatePolicy(prisma);
    if (!policy.minVersion || policy.minVersion === "0.0.0") {
      return true;
    }
    if (!version?.trim() || isAppVersionBelowMin(version, policy.minVersion)) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}
